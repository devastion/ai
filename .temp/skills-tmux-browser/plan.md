# tmux and web-browser Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `tmux` and `web-browser` as bundled skills, and make the safety gate check commands hidden inside tmux.

**Architecture:** The skills are Markdown plus scripts under `skills/<name>/`, validated by `check:resources` and shipped
by `packages/resources`. The gate change is one more case in the shell reader's `inner()` unwrapping
(`packages/safety-gate/src/shell.ts`), the same mechanism that already unwraps `sudo`, `xargs`, `watch` and `bash -c`.

**Tech Stack:** Markdown skills, bash (tmux helper), Node ≥ 22 ESM scripts with global `WebSocket`/`fetch`, TypeScript
(gate), Vitest via `vp test`.

**Spec:** `.temp/skills-tmux-browser/spec.md`

## Global Constraints

- Work in the worktree `.worktrees/upstream-features`; use `vp`, never `pnpm`/`npm`/`npx`.
- Code has no comments (directives and shebangs excepted). Markdown is exempt.
- Skill `name` = directory name, kebab-case; `description` ≤ 1024 chars, says what then when, YAML-safe; every relative
  link resolves (`skills/write-skill/scripts/validate.sh`). Follow `skills/write-skill/SKILL.md` for the body.
- Bash scripts start `#!/usr/bin/env bash` and `set -euo pipefail`; Node scripts `#!/usr/bin/env node`, executable.
- No writes under `$HOME`; temp paths come from `$TMPDIR` (fallback `/tmp`).
- Commit only after the user approves that commit; subject imperative, sentence case, ≤ 72 chars, body `- ` bullets.

## Review Focus

- `send-keys -l` with a literal string containing `;` (`send-keys -l 'ls; rm -rf x'`): the whole string is one script,
  so `rm -rf x` is still seen. Pinned in Task 1.
- `tmux -S /tmp/sock send-keys …` (global options before the subcommand) must still unwrap. Pinned in Task 1.
- Key names (`Enter`, `C-c`, `Escape`) must not turn an allowed command into an `ask`. Pinned in Task 1.
- `start` when port 9222 is already taken by a non-skill Chrome: refuse, don't attach. Pinned in Task 3 (manual check).
- `wait-for-text` on the private socket (mitsuhiko's version forgot `-S`): the helper takes the socket. Task 2.

---

### Task 1: Gate unwraps tmux shell commands

**Files:**
- Modify: `packages/safety-gate/src/shell.ts` (`inner()`)
- Test: `packages/safety-gate/tests/gate.test.ts` (`describe('shell reader')`, `describe('command rules')`)
- Modify: `apps/docs/extensions/safety-gate.md` (the list of unwrapped wrappers)

**Interfaces:**
- Consumes: `inner(cmd: SimpleCommand): Inner | undefined`, `skipOptions`, `analyze`.
- Produces: nothing new exported.

- [ ] **Step 1: Write the failing tests**

```ts
it('unwraps the commands tmux hands to a shell', () => {
  const names = (s: string) => analyze(s).map((c) => c.argv[0]);
  expect(names(`tmux send-keys -t s 'rm -rf x' Enter`)).toContain('rm');
  expect(names(`tmux -S /tmp/sock send -l -t s.0 'ls; git push -f'`)).toEqual(
    expect.arrayContaining(['ls', 'git']),
  );
  expect(names(`tmux new-session -d -s s 'git clean -f'`)).toContain('git');
  expect(names(`tmux split-window -h -t s 'git reset --hard'`)).toContain('git');
  expect(names(`tmux capture-pane -p -t s`)).toEqual(['tmux']);
});
```

In `describe('command rules')`: `bash("tmux send-keys -t s 'git push --force' Enter").action` equals
`bash('git push --force').action`, and `bash('tmux send-keys -t s C-c').action` equals `bash('tmux kill-session -t s').action`.

- [ ] **Step 2: Run to verify they fail**

Run: `vp test packages/safety-gate` — Expected: the two new tests FAIL.

- [ ] **Step 3: Add a `case 'tmux'` to `inner()`**

Skip global options (`-L`, `-S`, `-f`, `-c` take a value; `-2`, `-u`, `-v`, `-N` don't), read the subcommand, then:
- `send-keys` / `send`: skip `-t`, `-N` (value) and `-l`, `-R`, `-M`, `-X`, `-H`, `-K` (flags); the remaining args joined
  with `' '` are one script. Key names stay in the script: an unknown command name like `Enter` matches no rule.
- `new-session` / `new`, `new-window` / `neww`, `split-window` / `splitw`, `respawn-pane` / `respawnp`, `run-shell` /
  `run`: skip their value options (`-t`, `-s`, `-n`, `-c`, `-e`, `-x`, `-y`, `-l`, `-F`, `-d` is a flag); the first
  remaining arg and the rest joined is one script.
- Any other subcommand: `undefined`.

- [ ] **Step 4: Run to verify they pass**

Run: `vp test packages/safety-gate` — Expected: PASS, including the existing reader tests.

- [ ] **Step 5: Document** the tmux unwrapping next to the existing wrapper list in `apps/docs/extensions/safety-gate.md`.

- [ ] **Step 6: Check and offer the commit**

Run: `vp run check` — Expected: PASS. Offer: `Check commands that tmux hands to a shell`.

### Task 2: `tmux` skill

**Files:**
- Create: `skills/tmux/SKILL.md`
- Create: `skills/tmux/scripts/wait-for-text.sh`

**Interfaces:**
- Produces: `wait-for-text.sh -S <socket> -t <target> -p <regex> [-F] [-T seconds=15] [-i interval=0.5] [-l lines=1000]`,
  exit 0 on match, 1 on timeout with the last capture on stderr.

- [ ] **Step 1: Write `SKILL.md`**

Frontmatter `name: tmux`, description along the lines of: "Drive an interactive terminal program (Python or Node REPL,
gdb or lldb, psql, a TUI) in a private tmux session: send keys, read the screen, wait for output. Use when a command
needs a live terminal that the bash tool cannot hold open." It must not claim dev servers or watchers (the `process`
tool's **Background process** owns those). Body, as checkable steps:
1. Socket: `SOCK="${TMPDIR:-/tmp}/${PWD##*/}-tmux.sock"`; every call is `tmux -S "$SOCK" …`.
2. Start: `new-session -d -s <slug> -x 200 -y 50`, then print the watch command for the user
   (`tmux -S "$SOCK" attach -t <slug>`) immediately and again at the end.
3. Send literal text with `send-keys -l --`, then keys (`Enter`, `C-c`) in a separate call.
4. Read with `capture-pane -p -J -t <target> -S -200`; wait with `scripts/wait-for-text.sh`.
5. Program notes: `PYTHON_BASIC_REPL=1` for Python, `set pagination off` for gdb, prefer lldb on macOS.
6. Clean up: `kill-session -t <slug>`; `kill-server` when the socket has no sessions left.
7. Note that commands sent with `send-keys` are checked by the safety gate like any other command.

- [ ] **Step 2: Write `scripts/wait-for-text.sh`** to the interface above (poll `capture-pane -p -J -S -<lines>`,
  `grep -E` or `grep -F`), executable.

- [ ] **Step 3: Verify**

Run: `vp run check:resources` — Expected: PASS. Then by hand:
`S=$TMPDIR/t.sock; tmux -S $S new -d -s t; tmux -S $S send -t t -l 'echo ready'; tmux -S $S send -t t Enter;
skills/tmux/scripts/wait-for-text.sh -S $S -t t -p ready; echo $?; tmux -S $S kill-server` — Expected: `0`.

- [ ] **Step 4: Offer the commit**: `Add the tmux skill`.

### Task 3: `web-browser` skill

**Files:**
- Create: `skills/web-browser/SKILL.md`
- Create: `skills/web-browser/scripts/{cdp.js,start.js,stop.js,nav.js,eval.js,screenshot.js}`

**Interfaces:**
- `cdp.js` exports `stateDir(): string` (`${TMPDIR:-/tmp}/web-browser-skill`), `readState(): {pid, port} | undefined`,
  `connect(port: number): Promise<Page>` where `Page = { send(method: string, params?: object): Promise<object>; close(): void }`
  attaches to the first `page` target from `http://127.0.0.1:<port>/json/list`.
- CLI: `start.js [--headed]` (default headless, port `BROWSER_DEBUG_PORT` or 9222), `stop.js`, `nav.js <url>`,
  `eval.js '<expression>'` (prints the JSON value; `awaitPromise: true`), `screenshot.js [--full-page]` (prints the PNG path).

- [ ] **Step 1: Write `cdp.js`** with the interface above, using global `fetch` and `WebSocket` only.

- [ ] **Step 2: Write `start.js`**: refuse with a message naming the port when `/json/version` already answers and the
  state file's pid is not alive or not ours; find Chrome at `BROWSER_BIN`, `/Applications/Google Chrome.app/…`,
  `/Applications/Chromium.app/…`; spawn detached with `--remote-debugging-port`, `--user-data-dir=<stateDir>/profile`,
  `--no-first-run`, `--headless=new` unless `--headed`; write `{pid, port}`; wait until `/json/version` answers (10 s).

- [ ] **Step 3: Write `stop.js`** (SIGTERM the state pid, remove the state file), `nav.js` (`Page.navigate`, then wait for
  `Page.loadEventFired`), `eval.js` (`Runtime.evaluate`, `returnByValue: true`, exit 1 on `exceptionDetails`),
  `screenshot.js` (`Page.captureScreenshot`, write to `<stateDir>/shot-<timestamp>.png`).

- [ ] **Step 4: Write `SKILL.md`**: description "Drive a local Chrome over the DevTools protocol: open pages, run
  JavaScript, take screenshots. Use to check a web page or app the way a browser renders it, beyond fetching its
  text." Must not claim web search or page fetching (pi-web-access owns those). Body: the CLI table, start → work →
  stop, one example per script, and that `stop.js` must run before the turn ends.

- [ ] **Step 5: Verify** (acceptance criterion 6): run the five commands from the spec with plain `node`; then
  `vp run check:resources`. Expected: `Example Domain`, a PNG path that exists, PASS.

- [ ] **Step 6: Build and verify**: `.agents/skills/build-and-verify/scripts/run.sh` — Expected: PASS (both skills load).

- [ ] **Step 7: Offer the commit**: `Add the web-browser skill`. Offer the user the routing evals for both
  descriptions (`apps/docs/development/evals.md`).

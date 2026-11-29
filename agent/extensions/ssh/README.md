# ssh

A pi extension that runs the agent's file and shell tools on a remote machine over SSH. pi itself
(UI, model calls, session files, other extensions) stays local.

```
pi --ssh [user@]host[:path]
/ssh                         state: target, remote path, OS, since, missing optional tools
/ssh connect <target>        completes Host entries from ~/.ssh/config
/ssh disconnect
```

Target forms: `devbox`, `me@10.0.0.5:/srv/app`, `devbox:~/src/app` (`~` is expanded remotely),
`[::1]:/srv`. A host that starts with `-`, or any whitespace or control character, is rejected.

## How it works

- **Transport:** the local `ssh` binary with `BatchMode=yes`, one multiplexed connection
  (`ControlMaster=auto`, `ControlPersist`), keep-alive, no agent/X11 forwarding, no TTY. Host-key
  checks are never weakened. Commands run as `ssh <opts> <host> -- sh -c '<script>'` with POSIX
  single-quote escaping (`src/quote.ts`).
- **Tools:** `read`, `write`, `edit`, `bash`, `ls` and `find` are re-registered with the built-in
  definition (schema, prompt text, renderers) and only `execute` replaced. They check the state on
  every call; connecting never re-registers them. `grep` and `powershell` are removed from the
  active tools while connected; `bash` gets a guideline to search with `rg`.
- **Writes** pipe the content to `cat > <tmp> && mv <tmp> <path>` through stdin, never argv.
- **Connection loss:** exit code 255 is retried once (for `bash`, only before any output). A second
  failure throws a lost-connection error and the session stays remote.
- **System prompt:** the working-directory section is rewritten and an SSH paragraph is appended.
- **`!` / `!!`** run on the remote while connected.
- **Session:** `ssh:target` entries record connect and disconnect. On `resume` or `fork` pi asks
  `Reconnect over SSH?`; without a UI it stays local and writes an `ssh:skipped` entry. `--ssh` wins.

## Status event `ssh/status/v1`

Published on `pi.events` on connect, on disconnect and at `session_start` when not connected.
Send `ssh/status/request/v1` (no payload) to get the current state re-emitted.

```ts
type SshStatusV1 = {
  active: null | { host: string; path: string; os: string; since: number };
};
```

The footer shows `⇄ host:path` under the status key `ssh`.

## Configuration

`<agent dir>/ssh.json` (global only). Invalid values fall back to the defaults with one warning.

```json
{ "connectTimeoutSec": 10, "controlPersistSec": 60, "operationTimeoutSec": 30, "extraSshArgs": [] }
```

`extraSshArgs` goes before the host (for example `["-J", "bastion"]`). Entries that disable
host-key checking (`StrictHostKeyChecking=no`, `UserKnownHostsFile=/dev/null`) are dropped with a
warning.

## Non-goals

- Password or passphrase prompts (keys or an agent only).
- Windows remotes (POSIX shells only; Linux, Darwin, FreeBSD, OpenBSD).
- Several simultaneous remotes.
- File sync, port forwarding, remote pi installs.
- Making other extensions SSH-aware: this extension publishes state, each consumer decides.
- A tool that lets the model connect or disconnect. Only the user can.
- Remote `grep`. It is removed while connected; an extension that overrides `grep` (for example
  `openspec-pi-fff`) is out of scope here.

## Effects on other extensions (spec §10, tracked in their own specs)

| Extension     | Problem while remote                                         | Required behaviour                                                                                                  |
| ------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `guard`       | Path rules resolve and realpath against the local filesystem | Use the remote cwd as the root and skip local realpath. Keep shell rules unchanged. Bash command checks still apply |
| `statusline`  | Git badges and diff describe the local repo                  | Hide git items while remote; the `ssh` status shows the target                                                      |
| `header`      | The environment line describes the local machine             | Hide it (`specs/header.md` §6)                                                                                      |
| `diagnostics` | Runs `tsc`/`ruff` locally on remote paths                    | Skip while remote, or run through `ssh` (decide in its spec)                                                        |
| `checkpoint`  | Snapshots the local repo                                     | Skip while remote, and say so in its status                                                                         |
| `process`     | Spawns local processes that do not belong to the remote host | Refuse every action while remote (reads `ssh/status/v1`); the tool is also taken out of the active tools            |

## Known limits

- `bash` does not forward `env` from pi (the `PI_*` session variables); the remote shell has its own.
- A write goes through a temp file and `mv`, so an existing file's mode and ownership are not kept.
- `ls` uses `ls -1ApL` (file names with newlines break the listing). `find` prefers `rg --files`
  and falls back to an approximate `find` translation of the glob when `rg` is missing.
- The `~` of a tool path is carried through pi's local expansion with a marker (`src/paths.ts`).
  Error messages show the remote form.
- A remote command that itself exits with 255 before printing anything is retried once.
- Control sockets live in `<tmpdir>/pi-ssh-<uid>` (mode 0700), or `/tmp/pi-ssh-<uid>` when the temp
  directory path would make the socket path too long.

## Verified against pi 1.7.0

See the comment block at the top of `src/index.ts`. Still open: argument-completion `value`
semantics in a live TUI, and every item in the manual checklist (real host, multiplexing speed,
network loss within ~45 s, `grep` back after disconnect, `header`/`statusline` integration).

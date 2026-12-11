# @devastion/safety-gate

Checks every tool call before it runs and blocks it, or asks the user, when a rule matches. Nested calls (codemode,
`tool_search`) are checked too; the user's own `!` commands are not. In print and JSON mode there is no user, so `ask`
blocks, and the block reason tells the model to continue without the call.

The gate is a pattern-matching guardrail against mistakes, not a sandbox: it reads tool inputs and shell text, and code
it cannot read (a script file, a program's own behaviour) runs unchecked.

- Entry: `src/index.ts`. Decision without Pi: `src/gate.ts`; shell reader: `src/shell.ts`; rules: `src/rules.ts`.
- Options: `src/config.ts`, key `safety-gate` in `extensions.json`. Change a built-in rule's action with `actions`
  (rule id to `allow`, `ask` or `block`), add command rules with `commandRules` (a regular expression per simple
  command) and protected paths with `pathRules` (a glob and the access it restricts). A project file can only tighten
  the options (`src/merge.ts`):
  - `enabled: false`, `disabledRules` and `toolNameExclude` in a project file are ignored.
  - `actions` and `tools` only become stricter: a project can raise an action, or name a new tool with `ask` or
    `block`; an `allow` it sets is dropped.
  - `commandRules` and `pathRules` from the project are added to the user's.
  - `commandTools`, `codeTools` and `pathTools` only gain tools the lower layers do not name; an entry adds checks of
    that tool's input and never exempts it from another rule, `destructive-tool-name` included.
- A `commandRules` pattern that is not a valid regular expression fails closed: the rule matches every command, and
  each session start warns with the rule's id.
- Interactive confirmation: Allow once, Allow this exact call for the session (kept in memory only), or Block. Before it
  waits, it emits `user:blocked` on `pi.events` with `{ source: "safety-gate", summary }`.
- Other tools that run shell commands are checked like `bash` when `commandTools` names their command field (a command,
  or a list of commands each checked). The default covers the `tools` extension's `process` tool, so a background `start`
  cannot bypass the rules, the `tmux` extension's `terminal` tool (`input`: the program `start` runs and the text `send`
  types, so typing into a shell session is checked too), and context-mode's `ctx_batch` (`commands`).
- Tools that run code in a language their input names are listed in `codeTools`: shell code is checked like `bash`; any
  other language asks, since the gate cannot read it (Allow this exact call for the session then covers that tool and
  language). The default covers context-mode's `ctx_execute`.
- Tools that read files are listed in `pathTools` with their path fields, checked like the path of `read`; a value with
  `*`, `?` or `[` is checked as a glob (see below). The default covers context-mode's `ctx_execute` (`file`) and
  `ctx_index` (`path`), and pi-fff's `ffgrep` and `fffind` (`path`) and `fff-multi-grep` (`constraints`); in pi-fff's
  override mode its tools are `grep` and `find`, whose `path` the gate checks like Pi's own, and `multi_grep`
  (`constraints`).

## Built-in rules

| Id                        | Action | Matches                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rm-recursive`            | ask    | `rm -r`/`-R`/`--recursive`, PowerShell `Remove-Item -Recurse` and its aliases                                                                                                                                                                                                                                                               |
| `find-delete`             | ask    | `find … -delete`                                                                                                                                                                                                                                                                                                                            |
| `git-reset-hard`          | ask    | `git reset --hard`/`--merge`/`--keep`                                                                                                                                                                                                                                                                                                       |
| `git-discard-changes`     | ask    | `git checkout -f`/`--`/`--pathspec-from-file`, `git restore` of the worktree, `git switch -f`/`--discard-changes`, `git stash drop`/`clear`                                                                                                                                                                                                 |
| `git-clean`               | ask    | `git clean -f`                                                                                                                                                                                                                                                                                                                              |
| `git-push-force`          | ask    | `git push -f`/`--force*`/`--mirror`/`--delete`/`-d`/`--prune`, `+ref` and `:ref` refspecs                                                                                                                                                                                                                                                   |
| `git-branch-force-delete` | ask    | `git branch -D`, `--delete --force`                                                                                                                                                                                                                                                                                                         |
| `git-history-rewrite`     | ask    | `git filter-branch`, `filter-repo`, `reflog expire`/`delete`, `update-ref -d`                                                                                                                                                                                                                                                               |
| `sql-destructive`         | ask    | `DROP TABLE/DATABASE/SCHEMA/VIEW/INDEX/COLLECTION`, `TRUNCATE`, `DELETE FROM x` without `WHERE` in its statement, in arguments or heredocs                                                                                                                                                                                                  |
| `disk-write`              | ask    | `mkfs*`, `wipefs`, `fdisk`, `sfdisk`, `parted`, `shred`, `dd of=`, `diskutil erase*`/`partition*`/`zero*`/`randomdisk*`/`secureerase*`/`reformat*`                                                                                                                                                                                          |
| `permission-change`       | ask    | `chmod`/`chown`/`chgrp -R`, `chmod 777`/`0777`/`a+rwx`/`ugo+rwx`/`o+w`                                                                                                                                                                                                                                                                      |
| `privilege-escalation`    | ask    | `sudo`, `doas`, `su`, `pkexec`                                                                                                                                                                                                                                                                                                              |
| `pipe-to-shell`           | ask    | `curl`/`wget`/`fetch` piped into a shell or interpreter                                                                                                                                                                                                                                                                                     |
| `inline-code`             | ask    | code given to an interpreter on its command line or stdin: `python`/`python3 -c`, `node -e`/`-p`/`--eval`/`--print`, `bun -e`/`-p`, `perl -e`/`-E`, `ruby -e`, `deno eval`, and a heredoc fed to `python`, `node`, `bun`, `perl` or `ruby` without a script (or with `-`)                                                                   |
| `rsync-delete`            | ask    | `rsync --delete*`                                                                                                                                                                                                                                                                                                                           |
| `truncate`                | ask    | `truncate`                                                                                                                                                                                                                                                                                                                                  |
| `infra-destroy`           | ask    | `terraform`/`tofu`/`terragrunt` `destroy` or `apply -destroy`, `pulumi destroy`, `kubectl delete`, `helm uninstall`/`delete`                                                                                                                                                                                                                |
| `container-prune`         | ask    | `docker`/`podman` `… prune`, `volume rm`/`remove`                                                                                                                                                                                                                                                                                           |
| `db-destructive-cli`      | ask    | `dropdb`, `redis-cli flushall`/`flushdb`, `prisma migrate reset`, `prisma db push --force-reset`                                                                                                                                                                                                                                            |
| `cloud-delete`            | ask    | `aws s3 rm --recursive`, `aws s3 rb --force`, `gsutil rm -r`, `gcloud storage rm --recursive`                                                                                                                                                                                                                                               |
| `destructive-tool-name`   | ask    | a tool whose name has the word `delete`, `drop`, `destroy`, `purge`, `truncate` or `wipe` (`mcp__db__drop_table`, `deleteIssue`), unless the user's `toolNameExclude` names it                                                                                                                                                              |
| `nesting-too-deep`        | ask    | commands nested (`bash -c`, `eval`, `$(…)`, wrappers) deeper than the shell reader follows, which no other rule saw                                                                                                                                                                                                                         |
| `secret-files`            | block  | read or write of `.env*` (not `.env.example`/`.sample`/`.template`/`.dist`), keys and certificates, `.netrc`, `.npmrc`, `.pypirc`, `.git-credentials`, `.pgpass`, `.aws/credentials`, `.ssh/` and its files (not `*.pub`, `known_hosts`, `config`), `.gnupg/` and its files, `.docker/config.json`, `.kube/config`, the agent's `auth.json` |
| `git-internals`           | ask    | writes inside `.git/`                                                                                                                                                                                                                                                                                                                       |
| `agent-config`            | ask    | writes inside the agent's user config dir or the project's agent config dir                                                                                                                                                                                                                                                                 |

Command rules see each simple command after the shell reader splits `;`, `&&`, `||`, pipes and subshells and unwraps
`$(…)`, backticks, `bash -c`, `eval`, heredocs fed to a shell, `find -exec`, wrappers (`sudo`, `env`, `xargs`,
`timeout`, `nice`, `nohup`, …) and the shell text tmux hands to a shell (`send-keys` keys, the command of `new-session`,
`new-window`, `split-window`, `respawn-pane`, `run-shell`), and the command run elsewhere by `ssh [options] host
<command>`, `docker`/`podman` `exec [options] <container> <command>` and `kubectl exec … -- <command>` (checked with the
same rules, its paths as if they were local), skipping leading reserved words (`then`, `do`, `{`, `!`, …). Rules for
project tools (`prisma`, `terraform`, `docker`, …) also see them behind a package runner (`npx`, `pnpm exec`, `bunx`,
`vp exec`, `uvx`, …). Path rules see `read`, `write`, `edit`, `grep` and `find` paths and the operands and
redirections of bash commands.

The shell reader substitutes a variable assigned earlier in the same command line (`f=.env; cat $f`, `export F=…`,
`${f}`, `+=`) before the rules see the words; a variable it has not seen assigned stays as written. An operand or
redirection with an unquoted `*`, `?` or `[` is checked as a glob: it takes the action of every path rule it could
match, following the shell's rule that a wildcard does not match a leading `.` (`cat .en?`, `cat *.pem`,
`cat ~/.ssh/*` hit `secret-files`; `ls *.ts`, `rm *` and `cat ~/.ssh/*.pub` do not). Against a rule glob without `/`
(`*.pem`, `id_rsa`), only a glob whose last part has a literal character counts, so a bare `*` does not. Code an
interpreter runs from a file is not read; inline code asks (`inline-code`).

Rule ideas follow [cc-safety-net](https://github.com/kenryu42/cc-safety-net) (MIT, © J Liew) and
[pi-confirm-destructive](https://github.com/spences10/my-pi/tree/main/packages/pi-confirm-destructive) (MIT, © Scott
Spence); no code is copied.

## Git tools

The `git_*` tools of [Tools](./tools.md#git) do not go through the `bash` gate, on purpose: they run git with argv
(never a shell), refuse what git would refuse, and carry their own confirmations. Commits, landing on a base, aborting
a merge or rebase, skipping a step, undoing a rebase, rewriting published commits and removing a risky worktree each
ask the user through the UI kit, and refuse without a UI. No `git_*` tool deletes or pushes: `git_push` does not
exist, so pushing stays a `bash` command this gate checks. A `git` command typed into `bash` is still checked by the
rules above.

<!--@include: ../.vitepress/options/safety-gate.md-->

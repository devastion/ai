# Workspace

Run `/workspace <path>` to continue a copy of the active Pi session in another local directory. Use an absolute path, a path relative to the session's current directory, or `~/…`. Type spaces directly without shell quoting. Symlinks resolve to their target; switching to the same directory has no effect. This command does not create Git worktrees or change the process's working directory.

The new session has its own ID and a private JSONL file in the target directory's default Pi session store, or in your active custom store. It copies all branches from the live session, including entries not yet flushed to disk. A non-message marker points to the selected branch (or to no history if the selection was empty). The source is not edited or flushed by this command. Sessions started with `--no-session` cannot be copied.

Pi runs its normal session-switch and project-trust flow for the destination. An explicit veto removes only the command's copy. If the switch throws, the copy is kept because Pi might already have opened it. The command does not prompt a model.

The snapshot includes inactive branches and may contain sensitive history. Target-project extensions allowed by Pi's trust flow can read it. Use a session store and destination directory that other users cannot modify: Pi opens the snapshot and workspace by path, so writable shared directories can be substituted during the switch.

The command is local-only. Restart without `--ssh` if you launched Pi with that flag. Disconnect active SSH first. A branch with a saved SSH target is refused even if SSH is not currently connected; choose a branch without a target or one with a later recorded disconnect. A loaded SSH command must report unambiguous inactive status. The command checks Pi CLI arguments and this repository's SSH status protocol; it does not manage SSH flags injected independently by an embedding SDK or remote tools installed by other extensions.

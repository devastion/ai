// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, doc, item, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const commitPrompt: Doc = doc(
  {
    description:
      'Draft a commit message for the staged changes, or split tracked changes into atomic commits, then commit after approval',
    'argument-hint': '[atomic [hunks]] [hint]',
  },
  p('<args>$@</args>'),
  p(`Read the first word of the args.
- ${code('atomic')} followed by ${code('hunks')}: atomic hunk mode. The rest is the hint.
- ${code('atomic')}: atomic mode. The rest is the hint.
- Anything else: plain mode. All of it is the hint.`),
  p(
    `Rules for every mode. Never push, amend, reset, or run ${code('git add -A')}, ${code('git add .')}, ${code('git commit -a')} or ${code('git commit --no-verify')}. Never stage or commit an untracked file. Stage only explicit paths. Hooks may run and can change the index, working tree or message; if a hook fails, inspect HEAD, index and working tree to determine what happened, then stop and report. A failing post-commit hook may run after the commit exists.`,
  ),
  p(
    `Approval: proceed only with explicit approval of the exact current commit (message and staged changes) or exact atomic plan (messages, paths and hunks). A prior explicit approval counts only if it matches exactly; otherwise show the current message and changes or plan and call ${code('ask_user')} with options ${code('Commit')} and ${code('Cancel')}, default ${code('Cancel')}, ${code('allowOther: false')}. Proceed only on ${code('answered')} with ${code('Commit')}. Stop on ${code('unavailable')}, ${code('timeout')}, ${code('cancelled')}, ${code('Cancel')} or any other answer. If the tool does not exist, ask in plain text and stop. Recheck the approved content before committing; if it changes, stop and obtain fresh approval.`,
  ),
  p(
    `Use a fresh, uniquely named task-owned message file inside the repo, outside the index. Never overwrite or delete a pre-existing file. If safe exclusive creation is unavailable or blocked, stop. Write the exact approved message bytes, verify them before each commit, run ${code('git commit -F <message-file>')}, and remove only files created by this task; report cleanup failures. Never disable hooks.`,
  ),
  p(
    `Plain mode. If nothing is staged, run ${code('git status --short')}, show the output and stop.`,
  ),
  ol([
    `Run the ${code('committer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "committer"')}, ${code('run_in_background: false')}) in ${code('commit')} mode with the hint.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    `Show the exact message and complete ${code('git diff --cached --binary')} patch (not just names), snapshot both, and ask for approval.`,
    `On approval, write the approved message, then immediately before committing compare its exact bytes and a fresh ${code('git diff --cached --binary')} against the approved snapshots; stop on any mismatch and seek fresh approval. Commit only if both match. Afterward inspect the actual commit patch and message and index against the approved snapshots; if hooks changed anything, stop and report the actual result, without amending or overwriting user changes.`,
  ]),
  p(
    `Atomic mode and atomic hunk mode. Only tracked changes are split. Limit: an unstaged rename shows as a delete plus an untracked file. The new file is skipped with a warning (it is listed from the committer's ${code('<untracked>')} names), so rename with ${code('git mv')} first.`,
  ),
  ol([
    `Run ${code('git diff --cached --name-only')}. If it prints anything, show ${code('git status --short')} and stop without committing: the index must start empty.`,
    `Run the ${code('committer')} subagent (${code('subagent_type: "committer"')}, ${code('run_in_background: false')}) in ${code('atomic')} mode, or ${code('atomic hunks')} mode, with the hint.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    item(
      `Validate the plan against ${code('git status --porcelain -uno')}. Stop and show the problem if a check fails:`,
      ul([
        `Every changed path is in exactly one commit's ${code('<paths>')}, or only in ${code('<hunks>')} entries (in any number of commits, never also in ${code('<paths>')}), or in ${code('<excluded>')}. None is invented.`,
        `Hunk mode: run ${code('git diff -- <path>')} for each split file. Every ${code('@@')} hunk header must be named in exactly one commit's ${code('<hunks>')}, and every named hunk must exist.`,
        `Hunk mode: build each patch (see below) before approval and run ${code('git apply --cached --check')} on the first patch of each split file. The index is not touched.`,
        `No commit contains an untracked path.`,
      ]),
    ),
    `Before approval construct and snapshot the exact full staged patch for each planned commit in sequence against its planned parent, including full-file changes and selected hunks, plus the exact message bytes. Use an isolated temporary index without changing the real index or working tree; if any snapshot cannot be constructed or verified, stop. Show every complete patch, its hunk choices and exact message, plus excluded and skipped untracked paths. Ask for approval of these snapshots, not merely paths or hunk headers.`,
    item(
      'For each commit in order:',
      ol([
        `Stage it: ${code('git add -- <paths>')}. For ${code('<hunks>')}, build the patch yourself from ${code('git diff -- <path>')}: copy the file header (${code('diff --git')}, ${code('index')}, ${code('---')}, ${code('+++')} lines) and then only the chosen hunks, unchanged, keeping the leading space on every context line. Write it to a fresh uniquely named task-owned patch file in the repo, never staged or overwriting a pre-existing file, and run ${code('git apply --cached <patch-file>')}. Line offsets of later hunks may shift after an earlier commit; git apply tolerates that. If it fails, stop. Do not fall back to staging the whole file.`,
        `Run ${code('git diff --cached --name-only')} and check that it equals the commit's paths (whole files plus split files). If not, stop.`,
        `Write the approved message to the task-owned message file. Immediately before the commit, compare its exact bytes and the complete ${code('git diff --cached --binary')} against this commit's approved snapshots. Stop on any mismatch and obtain fresh approval; matching paths alone is insufficient. Run ${code('git commit -F <message-file>')} only on a match. Inspect the resulting commit patch and message and index against the snapshots; if a hook changed anything, stop and report the actual commit and remaining changes. Remove only task-owned files and report cleanup failures.`,
        `Before each commit snapshot the expected remaining tracked changes after that commit; afterward compare them exactly, including paths planned for later commits and excluded paths. If a hook changed any of them, stop rather than incorporating unapproved changes.`,
      ]),
    ),
    `After the last commit, run ${code('git status --porcelain -uno')}. If anything other than the excluded paths remains, stop and report it.`,
    `On any failure, remove only temporary files created by this task, reporting cleanup failures, then report the commits made and what is left. If something is staged, suggest ${code('git restore --staged -- <paths>')} to the user; never run ${code('git reset')}. Do not retry another way.`,
  ]),
  p(
    `Show: one line per commit (short hash and subject), the excluded paths, the skipped untracked names (from the committer's ${code('<untracked>')}), then ${code('git status --short')}. Flag any leftover ${code('.patch')} file or file in ${code('.pi/tmp/')}.`,
  ),
);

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
    `Rules for every mode. Never push, amend, reset, or run ${code('git add -A')}, ${code('git add .')}, ${code('git commit -a')} or ${code('git commit --no-verify')}. Never stage or commit an untracked file. Stage only explicit paths. Hooks may run: if one fails, the commit did not happen, so stop and report.`,
  ),
  p(
    `Approval: call ${code('ask_user')} with one question, options ${code('Commit')} and ${code('Cancel')}, default ${code('Commit')}, ${code('allowOther: false')}, and the message or plan as context. Proceed when the status is ${code('answered')} with ${code('Commit')}, or ${code('unavailable')} (print mode has nobody to ask). Stop on ${code('Cancel')}, ${code('timeout')}, ${code('cancelled')} or any other answer. If the ${code('ask_user')} tool does not exist, show the message or plan, ask in plain text and stop.`,
  ),
  p(
    `Passing a message: delete ${code('.pi/tmp/commit-msg.txt')} if it exists (edit-safety blocks overwriting a file you have not read), write the message with the Write tool to it, inside the repo, and run ${code('git commit -F .pi/tmp/commit-msg.txt')}. Do not use heredocs, ${code('-m')} with quoted text or ${code('/tmp')}: the guard matches words such as ${code('git push')} inside quoted text, treats unbalanced quotes (for example an apostrophe) as unparsable, which is an ${code('ask')} verdict and is denied in print mode, and also gives ${code('ask')} for writes to ${code('/tmp')} and a deny for writes inside ${code('.git/')}. Delete the file after each commit, also on failure.`,
  ),
  p(
    `Plain mode. If nothing is staged, run ${code('git status --short')}, show the output and stop.`,
  ),
  ol([
    `Run the ${code('committer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "committer"')}, ${code('run_in_background: false')}) in ${code('commit')} mode with the hint.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    'Show the message and ask for approval.',
    `On approval, write the message of its single ${code('<commit>')} to the message file and run ${code('git commit -F')} on it. Delete the file.`,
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
    `Show the plan (one block per commit: message, paths), the excluded paths and the skipped untracked paths. Ask for approval.`,
    item(
      'For each commit in order:',
      ol([
        `Stage it: ${code('git add -- <paths>')}. For ${code('<hunks>')}, build the patch yourself from ${code('git diff -- <path>')}: copy the file header (${code('diff --git')}, ${code('index')}, ${code('---')}, ${code('+++')} lines) and then only the chosen hunks, unchanged, keeping the leading space on every context line. Write it with the Write tool to ${code('.pi/tmp/atomic-<n>.patch')} (in the repo, never staged; delete an existing file first) and run ${code('git apply --cached .pi/tmp/atomic-<n>.patch')}. Line offsets of later hunks may shift after an earlier commit; git apply tolerates that. If it fails, stop. Do not fall back to staging the whole file.`,
        `Run ${code('git diff --cached --name-only')} and check that it equals the commit's paths (whole files plus split files). If not, stop.`,
        `Write the message file, run ${code('git commit -F .pi/tmp/commit-msg.txt')}, then delete the message file and the patch file.`,
        `Run ${code('git status --porcelain -uno')}. If a path appears that no later commit plans (a formatter hook changed it), stop.`,
      ]),
    ),
    `After the last commit, run ${code('git status --porcelain -uno')}. If anything other than the excluded paths remains, stop and report it.`,
    `On any failure, delete every file in ${code('.pi/tmp/')} that you wrote, then report the commits made and what is left. If something is staged, suggest ${code('git restore --staged -- <paths>')} to the user; never run ${code('git reset')}. Do not retry another way.`,
  ]),
  p(
    `Show: one line per commit (short hash and subject), the excluded paths, the skipped untracked names (from the committer's ${code('<untracked>')}), then ${code('git status --short')}. Flag any leftover ${code('.patch')} file or file in ${code('.pi/tmp/')}.`,
  ),
);

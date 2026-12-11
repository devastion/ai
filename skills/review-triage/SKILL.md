---
name: review-triage
description: Verify code review findings before changing code, separate each symptom from its proposed fix, and let the user pick what to fix. Use when acting on findings from a reviewer agent, another model or pull request comments.
disable-model-invocation: true
---

# review-triage

Treat each finding as a claim. Reviewers usually see a real symptom and often guess the wrong cause; a proposed fix
applied as written adds code nobody asked for. Leave the repository unchanged until the user picks; put scratch
reproductions in a temporary directory.

1. Collect the findings. For pull request comments, run `bash <this skill's directory>/scripts/pr-comments.sh [pr]`
   (number or URL; default: the current branch's pull request). It prints the unresolved review threads with
   `path:line`, then the review summaries and comments. Done when every finding has a number.
2. For each finding:
   1. Restate the symptom in one line: what goes wrong, for which input or state. Set the proposed fix aside as a
      hypothesis.
   2. Settle it from the code, checking any evidence the finding cites first (re-run it, re-read the lines):
      `confirmed` names the triggering caller, input or state (`file:line`), a failing command, or the requirement it
      breaks; `refuted` names where it is handled, why the input cannot occur, or where the behaviour is intended;
      `unverified` names what would settle it. "Unlikely" or "looks fine" is `unverified`.
   3. Name where the fix belongs. When the flagged line only shows the symptom, point at the upstream cause: a wrong
      producer, a missing invariant, an existing path the change went around.
   4. Give one to three directions, smallest first, each with a rough size. Prefer deleting or reverting the cause,
      changing the mechanism once, or routing through the bypassed path. A direction that adds a guard, fallback,
      retry, option or special case names the input that reaches it.
   5. Call it `fix` (with the recommended direction), `ask` (needs the user's decision) or `skip`. Default to `skip`
      for coverage requests that pin no confirmed defect, hardening against inputs the types or callers exclude, style
      without a repository rule behind it, and "consider" or "might" findings with no triggering input.
3. Report with [the triage template](templates/triage.md): one table ordered by verified priority, without refuted
   findings, then the directions for each `fix` and `ask` row, then the refuted findings with their evidence. Stop
   and wait for the user to pick, even when every call looks obvious.
4. Fix only the findings the user picks, one at a time, in the direction they chose. The spec is the one-line symptom
   plus that direction, not the review text. Stay within the size from triage; when the fix outgrows it or the cause
   turns out to be elsewhere, stop and report. Show a reproducible defect failing before and passing after with a
   command; add a test only with the user's approval. Run the relevant checks.
5. Report per finding: files and net lines changed, the proof, and anything skipped with the reason. For a recheck,
   review only the fix diff against the accepted findings, not the whole change again.

Adapted from ferologics'
[review-triage](https://github.com/ferologics/pi-skills/blob/main/review-triage/SKILL.md) skill (MIT, see
[LICENSE](LICENSE)).

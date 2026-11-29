# Act focuses

Three focuses share this file: `continue`, `handoff`, `learn`. Use the section that matches the prompt.

## continue

Mode `apply`.

1. Inspect the working state and the completed changes.
2. Identify the outstanding requirements.
3. Find the last verified state. Run the relevant checks when no fresh result exists.
4. Continue from that state in small steps (*PDCA*). Check each step before the next.
5. Report what you finished and what remains. Do not repeat completed work.

## handoff

Mode `read-only` in the repository: the handoff file goes to the temporary directory. Write a self-contained handoff for another agent.

1. Follow the `handoff` skill (`~/.agents/skills/handoff/SKILL.md`): reference specs, ADRs, issues and diffs by path or URL instead of copying them, add a suggested-skills section and redact secrets. Save the file where it says and give the path in the reply.
2. Cover objectives, requirements, decisions, completed changes, relevant files, verification results, blockers, constraints and exact next steps.
3. Leave out obsolete hypotheses.

## learn

Mode `apply`, gated on approval.

1. Review the session for reusable knowledge: project conventions, recurring mistakes, non-obvious constraints and useful commands.
2. Propose concise additions to `AGENTS.md`. Show the exact text and the target file. Prefer the most specific `AGENTS.md` that covers the knowledge.
3. Ask for approval before you change any file. A sub-agent returns the proposal and stops.

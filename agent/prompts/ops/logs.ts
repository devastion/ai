import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const logsPrompt: Doc = doc(
  {
    description: 'Summarise logs as a timeline, error groups and likely trigger',
    'argument-hint': '<source> [symptom]',
  },
  p(`<source>$1</source>
<symptom>\${@:2}</symptom>`),
  p(
    "If <source> is empty, ask me for a log path or a command that prints logs, and stop.\nDon't modify source or existing files. Allow only private task-owned temporary artifacts outside the repository; clean up only those artifacts and report creation or cleanup failures.\nIf <source> is a command, it must be read-only (no restarts, no deploys). If unsure, ask me before running it.",
  ),
  p(`Run the ${code('log-summarizer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "log-summarizer"')}, ${code('run_in_background: false')}) with the source and symptom.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    `Show: a one-line outcome, the timeline, the error groups with counts, the likely trigger, and up to 5 short excerpts. Not the raw ${code('<result>')} block.`,
  ),
);

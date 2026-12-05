import { checklist, code, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const performanceProfile: Doc = skillDoc({
  name: 'performance-profile',
  description:
    'Finds and fixes performance bottlenecks by measuring first, with a baseline and one change per run. Use when the user says something is slow, asks to profile, benchmark or optimize, or reports high CPU, memory use or latency. For repeated upstream HTTP requests and API fan-out, use api-performance; for SQL query plans and database-specific review, use sql-review; for behavior-preserving cleanup without a performance goal, use code-simplify.',
  title: 'Performance profile',
  intro: [
    p(
      'Make code measurably faster by changing only what measurement points at. Stop when the target is met.',
    ),
  ],
  defaults: [
    ul([
      `Mode ${code('apply')} runs the whole Workflow. Mode ${code('read-only')} stops after step 3: report the baseline, the hotspots by share of time and the change you would make first. Do not modify existing files in read-only mode. Create a private, uniquely named task-owned scratch directory outside the repository using exclusive creation before measurement; direct all temporary artifacts and tool outputs there. If creation fails or a tool would write elsewhere, stop and report it. Clean up only that directory and report cleanup failures. In apply mode, confine persistent writes to the approved target; use the same scratch rules for measurement artifacts. Obey stricter caller restrictions.`,
      `Use the language's standard profiler or the project's benchmark tool. Fall back to repeated wall-clock timing with ${code('time')} only when no profiler exists.`,
      'Agree on one metric and one target (for example p95 latency under 200 ms) before changing code.',
    ]),
  ],
  workflow: [
    p('Copy this checklist and tick it off:'),
    checklist([
      [false, '1. State metric, target, workload and environment.'],
      [false, '2. Run the baseline at least 5 times. Record median and spread.'],
      [false, '3. Profile. Name the top hotspot by share of total time.'],
      [false, '4. Make one change aimed at that hotspot.'],
      [false, '5. Re-run the identical workload. Compare median and spread against the baseline.'],
      [false, '6. Keep the change only if the gain exceeds the spread. Otherwise revert it.'],
      [false, '7. Stop when the target is met. Otherwise return to step 3.'],
    ]),
  ],
  validation: [
    p(
      'Before keeping a change, check that the tests still pass and that the workload, input size, build mode and machine match the baseline.',
    ),
  ],
  gotchas: [
    ul([
      'Do not optimize code that no profile flagged, however slow it looks.',
      'Never batch several changes in one run. You cannot attribute the gain.',
      'Profile an optimized build with realistic data. Debug builds and tiny inputs point at the wrong hotspot.',
      'Discard the first run: warm-up, caches and JIT skew it.',
      'A noisy machine hides small gains. Report the spread, not a single number.',
      'Check the whole path first for I/O, queries and N+1 calls. Micro-optimizing CPU rarely matters there.',
      'Report numbers as before/after with the same units. Do not claim a speedup without them.',
      'Keep the baseline file and results in the report, not only in your summary.',
    ]),
  ],
});

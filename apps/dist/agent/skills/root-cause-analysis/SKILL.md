---
name: root-cause-analysis
description: Diagnose bugs, regressions and intermittent failures by finding the first incorrect state and distinguishing competing explanations. Use for unexpected behavior, not routine code walkthroughs.
---

# Find the first divergence

1. State the smallest failing case: input, expected result and its source,
   observed result, environment and frequency. Separate a reported symptom from
   one you reproduced. Look for a known-good case that differs in one respect.
2. Follow that input through the actual entry point. Work back from the first
   visible failure to the last known-good state. Identify who creates, changes
   and consumes the suspect value. Check callers before blaming the callee.
3. For each plausible cause, predict an observation that would distinguish it
   from the others. Prefer existing logs, code, tests and version differences.
   For timing-dependent failures, see [event ordering](references/ordering.md).
4. Seek evidence against the leading explanation. If a probe is needed, choose
   the smallest reversible one, state what each result would mean and respect
   execution permissions. Do not edit code to test a guess without approval.
5. Explain how the cause produces the symptom and why the good case escapes it.
   If evidence runs out, label the explanation provisional and name the next
   observation. A passing retry alone does not disprove a failure.

If the input is too large or the version boundary unknown, use
`regression-isolation` for a controlled reduction. For races, use
`concurrency-analysis` to establish which outcomes are actually ordered.
For environmental differences, cross one variable between failing and passing
cases. A changed error is a different observation, not a successful reduction.

When two or more fixes that share one assumption have failed the same check,
stop fixing. Write the assumption as one sentence and make an observation that
would come out differently if it were false, such as how the failures are
distributed rather than how large they are. If it is false, look for what the
failures share that it did not predict. If it holds, ask what caused it; the
earlier fixes may have treated a consequence. Remove the condition rather than
adding cleanup that runs after it.

Return the cause or strongest remaining hypothesis, supporting locations,
reproduction status, alternatives ruled out, and the smallest correction at
its owner. Describe a regression check that fails before and passes after;
separate proposed checks from actual results.

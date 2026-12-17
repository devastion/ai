# Lifecycle checklist

- Before start: observe already-aborted signals and prevent new scheduling.
- During work: propagate deadlines to underlying operations. A race against a
  timeout stops waiting, not necessarily execution.
- At commit: recheck ownership after the last suspension. Stale failures and
  cleanup can overwrite newer state just as stale successes can.
- At settlement: assign a single terminal transition. Dispose listeners, timers
  and handles on every path; only the current owner releases its slot.
- At shutdown: stop intake, signal active tasks and join bounded cleanup. Avoid
  waiting for a callback while holding the very lock that callback requires.

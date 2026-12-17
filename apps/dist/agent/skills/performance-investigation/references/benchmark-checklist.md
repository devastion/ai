# Benchmark checklist

Before running, write the claim you expect to make in the words you would
ship, and the result that would change the decision. Read the measurement
script for what it times, counts and ignores. Check machine load with
`uptime` and cores with `sysctl -n hw.logicalcpu` or `nproc`. If you cannot
stop other load, interleave the sides and say so. Profile, tune or rerun only
when authorized; otherwise name the missing run or setting and report the
result as inconclusive.

1. Why is it not twice as good? Name the limiter, such as a core, a lock, the
   disk, the network or the load generator, from a profile or system counters
   taken in a run you do not report, and map it to source. A guess from
   reading code is not a limiter. If a change did not move the number, the
   limiter explains why.
2. Was every side tuned? Compare release builds, production flags, pools,
   batching, cache state, versions and data. A limiter that is a setting, such
   as a debug build, a commit per row or a missing index, means that side is
   untuned. Tune it and rerun before picking a winner. Narrowing the claim
   does not fix this when the user is choosing what to adopt.
3. Does it break a limit? Compare bytes per second with bandwidth and
   operations per second times cost with cores. For the same work without
   queueing or contention, removing a piece that takes a fraction p of the
   time cuts latency by at most p and raises throughput by at most 1/(1-p),
   about 11% for 10%. A result past the bound measured something else, or the
   removed piece also caused queueing, garbage collection or contention under
   load. Find out which before reporting it.
4. Did it error? Count failures and check that outputs are correct, not just
   present. Rejections are often fast and timeouts slow.
5. Does it reproduce? Run each side at least five times, alternating sides.
   Report the median and range. A gap inside the run-to-run variation is no
   measurable difference.
6. Does it matter? Next to any micro result, measure the end-to-end path a
   user waits on and report the micro result as a share of it.
7. Did the work happen? Confirm that requests arrived, rows were written and
   results were used. Lazy iterators, unawaited promises, eliminated dead code
   and timeouts all produce numbers for work that never ran.

For a ballpark the user asked for, one run is enough if you still check 4 and
7 and label it a single observation whose range and repeatability are not
established. A choice between options is never a ballpark.

Lead the report with the verdict: faster, slower, no measurable difference or
inconclusive. Give the number with its unit, run count, range and limiter.
Report inconclusive when the limiter is unknown, a side ran untuned or checks
4 and 7 did not run, and name the gap.

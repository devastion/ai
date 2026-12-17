# Mixed-version rollout

For each real interface, consider the combinations the deployment can produce:

| Producer           | Consumer            | Question                                                  |
| ------------------ | ------------------- | --------------------------------------------------------- |
| Old                | New                 | Can it read existing data and omitted fields?             |
| New                | Old                 | Will it ignore, reject or misinterpret new values?        |
| New                | New                 | Is the intended behavior reachable with shipped defaults? |
| Old after rollback | Data written by new | Can rollback still read and update it safely?             |

Include queued jobs, cached responses, backups and offline clients when their
lifetimes exceed deployment time. Check whether an old writer drops unknown
fields on a read-modify-write cycle. A successful parse alone is insufficient.

For an incompatible transition, identify the first irreversible write. Specify
which reader must ship first, when new writes may start, how to detect remaining
old consumers and what recovery is possible after that write. Do not prescribe
a multi-stage migration when all consumers change atomically and no old state
survives.

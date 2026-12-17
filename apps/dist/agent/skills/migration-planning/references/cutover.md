# Cutover gates

1. Expand readers and observe version coverage, including offline clients.
2. Shadow or sample new behavior; compare records by stable ID and version.
3. Backfill in restartable batches. Conditional writes must not replace newer
   live updates. Account for deletes and retries, not only total row counts.
4. Canary the new writer. Define a mismatch threshold, brake and recovery owner.
5. Switch reads only after reconciliation. Test how restored backups and delayed
   jobs are converted before removing legacy support.
6. Record the last rollback-compatible release. After destructive contraction,
   recovery may require restoring data or shipping a forward correction.

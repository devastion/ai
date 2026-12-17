# Calculate per-post metrics locally

Use a normalized UTF-8 CSV with a header. Use local anonymous IDs. Keep the
source export untouched. Map columns explicitly, checking that the export
has post-level counts for the same observation period. Never assume a blank
means zero.

```csv
post_id,impressions,reactions,comments,reposts,followers
A,1000,50,5,5,500
B,100,0,3,0,
```

With a local file the user has authorized you to analyze, run
`python3 scripts/metrics.py < /path/to/normalized.csv` from this skill's
directory. The script uses the standard library, reads stdin and prints JSON
lines with source row numbers. It never writes files. Match output by row,
excluding the header from the post count. Null means unavailable. An
interaction percentage of 6 means six actions per hundred impressions.
Multiple actions can come from the same person. Ratios are multiples.
Use the source counts for aggregation because displayed values are rounded.

Duplicate IDs indicate ambiguous rows, often cumulative snapshots. Resolve
the observation window first. On error discard the output and correct the
mapping. The script cannot assess cohorts, promotion status or attribution.

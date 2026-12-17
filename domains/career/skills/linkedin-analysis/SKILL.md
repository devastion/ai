---
name: linkedin-analysis
description: Analyze published LinkedIn posts using exports or supplied metrics. Compare engagement, reach relative to followers and discussion across formats or topics. Use linkedin-writing for drafts and pre-publication reviews.
---

# Find what worked on this account

Start with the author's goal, date range and observation window. Work from
provided exports, screenshots or aggregates. Keep exports and names private.
Do not request login details, scrape accounts or transmit rows to a service.

Use one row per post at a comparable age. Check identifiers, duplicate
snapshots, missing columns, time zones and metric definitions. Separate paid
and organic results, personal and company accounts, and lifetime and fixed
window data. Keep a count of excluded rows and why.

For comparable posts use these working definitions. Show any differences
from a platform-provided rate.

- Interaction rate = (reactions + comments + reposts) / impressions × 100%.
- Discussion ratio = comments / reactions.
- Reach multiple = impressions / followers at posting. Impressions can
  include repeat views. This ratio does not measure unique non-followers.

Missing inputs or zero denominators leave a metric unknown. A measured zero
numerator is valid. For totals divide sums over eligible rows. Use the
median of per-post rates to describe a typical post. For normalized CSV,
the optional [local calculator](references/csv.md) handles per-row arithmetic.
Use the formulas directly when the helper is unavailable.

Rank against the stated objective. Show counts alongside rates, flag small
denominators and check whether an outlier drives a conclusion. Compare
similar posts by format, topic or opening. Separate patterns from possible
causes. End with a testable change and the metric and window to watch.
Never infer a platform rule or guarantee reach from a small sample.

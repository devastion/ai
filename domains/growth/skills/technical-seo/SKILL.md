---
name: technical-seo
description: Audit or fix web indexing, redirects, canonical links, social previews and structured data. Use for technical page discoverability, not keyword strategy, copywriting or database schemas.
---

# Inspect what a crawler can retrieve

Identify the intended public URL, audience, locale and whether the page
should be indexed. Trace the route and metadata owner. For public URLs
inspect the response status, redirect destination, headers, raw head and
rendered output when available. Record which layers were actually observed.
A readable text extract can omit the head, scripts and headers. Never submit
private URLs or unpublished content to external validators.

1. Resolve availability and indexing first. Compare crawl rules, robots meta,
   response directives, canonical target, sitemap and internal links. Check
   that the preferred page is reachable and eligible. Keep deliberate preview
   and staging exclusions.
2. Check for duplicate tags from layouts and route overrides. Match title,
   description, canonical and social URL to the intended page. Check absolute
   preview image URLs and public asset access.
3. For JSON-LD, parse the data, follow entity IDs and compare claims against
   visible content. Separate syntax, schema correctness and eligibility for a
   specific search feature. Confirm current provider rules before promising
   support.

Prioritize blockers over presentation. Report the URL, observed evidence,
owner, minimal correction and a check against the deployed result. Distinguish
candidate signals from actual indexing, ranking and social cache behavior.

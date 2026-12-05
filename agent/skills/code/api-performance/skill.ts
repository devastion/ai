import { code, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const apiPerformance: Doc = skillDoc({
  name: 'api-performance',
  description:
    'Diagnoses and reduces repeated upstream HTTP requests, API N+1 fan-out and duplicate concurrent requests. Use when a page or API route repeatedly fetches the same resource, calls an upstream once per item, or an APM trace shows request fan-out. For database N+1 queries use sql-review; for other measured bottlenecks use performance-profile.',
  title: 'API performance',
  intro: [
    p('Measure upstream request fan-out, identify its cause and verify the smallest safe fix.'),
  ],
  defaults: [
    ul([
      'Respect read-only requests and production access restrictions. Use existing observability and project test tools; do not generate load against shared services without approval.',
      'Do not assume caching is safe: check authorization, privacy, freshness, invalidation and upstream cache directives first. A no-store response may be intentional.',
      'Reuse the existing HTTP client and cache facilities when suitable. Do not add a dependency or change an API contract without a clear need.',
    ]),
  ],
  workflow: [
    ol([
      '**Baseline.** Define the view or route, workload, distinct keys, upstream call count, latency and relevant response headers. Use traces or request logs to confirm the pattern; avoid logging credentials or private data.',
      '**Classify.** Repeated identical requests over time suggest refetching; simultaneous identical misses suggest a thundering herd; many distinct keys suggest per-item fan-out. A trace showing N calls alone does not prove which cause applies.',
      '**Choose a fix.** For safe, cacheable responses consider HTTP caching or client refetch policy. For concurrent identical misses consider bounded in-flight deduplication. For recurring misses consider a bounded TTL cache with explicit freshness and invalidation. For many distinct keys consider a batch API only when the client and upstream contract support it. Measure after each change.',
      '**Isolate.** Validate input and authorize every request before cache access. Partition cache and in-flight keys by every response-affecting input and authorization scope; do not share personalized responses across users or tenants. If isolation or cacheability cannot be proved, do not cache or deduplicate.',
      '**Bound and clean up.** Coalesce safe reads only by default; do not combine mutations unless the upstream contract explicitly permits a single execution to replace every request. Limit cache size, TTL, in-flight work and upstream timeouts. Remove settled in-flight entries on success and failure. Do not cache failed responses unless the existing contract explicitly requires a safe negative-cache policy.',
    ]),
  ],
  validation: [
    ul([
      'Add focused tests for the chosen fix: repeated requests, simultaneous misses, failure and retry, expiry or invalidation, and separation of users, tenants and response variants where applicable.',
      'Repeat the same workload and report before/after upstream call counts and latency, cache policy and TTL with their rationale. Report unmeasured results as unverified.',
      `Check ${code('Cache-Control')} and ${code('Vary')} against the actual content and authentication model; use shared caching only when explicitly safe.`,
    ]),
  ],
});

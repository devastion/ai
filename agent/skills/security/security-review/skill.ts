// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const securityReview: Doc = skillDoc({
  name: 'security-review',
  description:
    'Reviews code and configuration for security weaknesses with evidence, read-only. Use when the user asks for a security audit, vulnerability check, trust boundary review, failure mode review or unsafe default check of code. For a short pre-deploy gate, use security-checklist.',
  title: 'Security review',
  intro: [
    p(
      'Find weaknesses in code and configuration. Support each finding with evidence from the code. Read-only: never modify files, commit or push.',
    ),
  ],
  defaults: [
    ul([
      `Mode ${code('read-only')}. Never commit or push.`,
      `The prompt can name one focus from Pointers. With no focus, use focus ${code('audit')}.`,
      'If the target is missing and the focus has no default target, report that and stop.',
      `Scope is code and configuration. For a live web edge (headers, CDN, crawler policy), use the ${code('web-perimeter-owasp-2025-audit')} skill. For a pre-deploy pass or fail list, use the ${code('security-checklist')} skill.`,
    ]),
  ],
  workflow: [
    ol([
      '**Scope.** Read the target and the code it directly affects (callers, new units). Stay inside it.',
      '**Map.** List the trust boundaries: network input, files, environment, IPC, third-party services and the privilege of each process.',
      '**Trace.** Follow untrusted input from each entry point to each sink.',
      '**Verify.** Read the real code or configuration for each claim. Report a weakness as a finding only with a concrete attack path. List a speculative issue as a risk.',
      `**Report.** Fill ${code('templates/report.md')}. Order findings by severity: critical, high, medium, low.`,
    ]),
    section(
      'Focus procedures',
      ul([
        `**${code('audit')}** (OWASP ASVS, OWASP Top 10): inspect trust boundaries, authentication, authorization, session handling, input validation, secrets, cryptography and TLS, CORS, dependencies, CI and container permissions, resource exhaustion and fail-open behavior. Check each area against its ASVS chapter. Name the OWASP Top 10 category or CWE of each finding.`,
        `**${code('threat-model')}** (STRIDE, least privilege, defense in depth): list trust boundaries, permissions and failure modes. Apply STRIDE to each boundary. Find fail-open behavior and unsafe defaults. Recommend mitigations based on least privilege and independent layers.`,
      ]),
    ),
  ],
  validation: [
    p(
      'Before you report, check that each finding has an attack path and evidence, each inference is marked as inferred with the check that would confirm it, and no secret value appears in the output.',
    ),
  ],
  gotchas: [
    ul([
      'Never print, log or quote a secret value. Name the variable or key and its location only.',
      'Do not present a speculative issue as a finding.',
      'Recommend the narrowest permission the function needs, and independent layers so one failed control does not expose the asset.',
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      [
        [code('audit'), 'read-only', 'this repository', 'Focus procedures'],
        [code('threat-model'), 'read-only', 'this repository', 'Focus procedures'],
      ],
    ),
    ul([`${code('templates/report.md')}: report format.`]),
  ],
});

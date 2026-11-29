import { code, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const securityChecklist: Doc = skillDoc({
  name: 'security-checklist',
  description:
    'Runs a short pre-deploy security gate covering secrets, TLS, auth, least privilege, sensitive logging and dependency exposure, with pass or fail and evidence per item. Use when the user asks for a pre-deploy check, go-live review or release security gate. For an audit of code, use security-review.',
  title: 'Security checklist',
  intro: [
    p(
      'Give a fast pass or fail on the basic security items before a deploy. This is not a full audit.',
    ),
  ],
  defaults: [
    ul([
      "Inspect the repo, config and deploy files directly. Run the project's own scanners if present.",
      `Escape hatch: for a full audit, trust boundaries or threat modeling, use the ${code('security-review')} skill instead.`,
    ]),
  ],
  workflow: [
    p(
      `Check each item and record PASS, FAIL or N/A with evidence (${code('path:line')} or command output):`,
    ),
    ol([
      `**Secrets**: check the repo and history with ${code('bash scripts/scan-secrets.sh [repo]')}, resolved against this skill's directory; it defaults to the current directory, uses redacted gitleaks when installed, and otherwise reports keyword candidates and tracked secret-like filenames. Review candidates without exposing values; verify secrets are loaded from environment or a secret store.`,
      '**TLS**: encrypted transport on every external endpoint; certificate verification not disabled; plain HTTP redirects or is closed.',
      '**Auth**: every non-public route or endpoint requires authentication and authorization; no default credentials; admin interfaces not public.',
      '**Least privilege**: service accounts, containers and database users hold only the permissions they need; no root, no wildcard grants.',
      '**Sensitive logging**: logs and error messages exclude passwords, tokens, personal data and full request bodies; debug mode is off.',
      "**Dependencies**: lockfile present and versions pinned; the ecosystem's audit command reports no known high or critical issues; no unneeded open ports or exposed services.",
    ]),
  ],
  validation: [
    p(
      'Before you report, check that every PASS has evidence you observed and every FAIL names a location. An item you did not inspect is "Not checked", never PASS.',
    ),
  ],
  gotchas: [
    ul([
      'Absence of scanner hits is not proof for secrets. Gitleaks Git mode does not scan uncommitted files: report working-tree coverage as not checked unless separately scanned. The keyword fallback misses unlabeled tokens; scanner errors can also look like findings. Check config templates by hand and report scan limitations.',
      `Do not grep for secret keywords by hand. A matching line prints the value. When the script does not fit, use ${code('git grep -l')} for file names only.`,
      'Rate "disabled certificate verification" and "debug on" as FAIL even in a "temporary" setting.',
      'A secret in an example file that matches a real format is a FAIL until shown to be a placeholder.',
      'Do not print secret values in the report. Give the location and type only.',
      'End with a verdict: ready, ready after fixes (list them), or blocked.',
    ]),
  ],
});

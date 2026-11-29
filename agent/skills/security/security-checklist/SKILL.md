---
name: security-checklist
description: Runs a short pre-deploy security gate covering secrets, TLS, auth, least privilege, sensitive logging and dependency exposure, with pass or fail and evidence per item. Use when the user asks for a pre-deploy check, go-live review or release security gate. For an audit of code, use security-review.
---

# Security checklist

Give a fast pass or fail on the basic security items before a deploy. This is not a full audit.

## Defaults

- Inspect the repo, config and deploy files directly. Run the project's own scanners if present.
- Escape hatch: for a full audit, trust boundaries or threat modeling, use the `security-review` skill instead.

## Workflow

Check each item and record PASS, FAIL or N/A with evidence (`path:line` or command output):

1. **Secrets**: none in the repo or history (run `bash scripts/scan-secrets.sh <repo>`, resolved against this skill's directory; it uses gitleaks when installed and prints locations, never values); loaded from environment or a secret store.
2. **TLS**: encrypted transport on every external endpoint; certificate verification not disabled; plain HTTP redirects or is closed.
3. **Auth**: every non-public route or endpoint requires authentication and authorization; no default credentials; admin interfaces not public.
4. **Least privilege**: service accounts, containers and database users hold only the permissions they need; no root, no wildcard grants.
5. **Sensitive logging**: logs and error messages exclude passwords, tokens, personal data and full request bodies; debug mode is off.
6. **Dependencies**: lockfile present and versions pinned; the ecosystem's audit command reports no known high or critical issues; no unneeded open ports or exposed services.

## Validation

Before you report, check that every PASS has evidence you observed and every FAIL names a location. An item you did not inspect is "Not checked", never PASS.

## Gotchas

- Absence of scanner hits is not proof for secrets. The keyword fallback misses unlabeled tokens. Check config templates by hand.
- Do not grep for secret keywords by hand. A matching line prints the value. When the script does not fit, use `git grep -l` for file names only.
- Rate "disabled certificate verification" and "debug on" as FAIL even in a "temporary" setting.
- A secret in an example file that matches a real format is a FAIL until shown to be a placeholder.
- Do not print secret values in the report. Give the location and type only.
- End with a verdict: ready, ready after fixes (list them), or blocked.

---
name: api-review
description: Reviews an HTTP API design or spec and reports findings with severity, including breaking changes against an existing API. Use when the user asks to review an API, OpenAPI spec, endpoint, schema change, pagination, error format, versioning, or backward compatibility.
---

# API review

Review an API design or diff and report findings with severity. Read-only: do not edit the spec or code.

## Defaults

- Review the spec file if one exists (OpenAPI, JSON Schema, proto). Otherwise review route handlers and their request and response types.
- For a change, diff against the base revision with `git diff <base> -- <paths>`. Without a baseline, skip the breaking-change step and say so.
- Escape hatch: if a spec and the code disagree, treat the code as the real contract and flag the drift.

## Workflow

1. **Inventory.** List each changed or reviewed endpoint: method, path, request, response, status codes.
2. **Breaking changes** (only with a baseline). Compare old and new contract.
3. **Checklist.** Check each item below per endpoint.
4. **Report.** One finding per line: `severity | path:line or METHOD /path | problem | fix`.

### Checklist

- **Naming:** plural nouns for collections, no verbs in paths, one casing style for fields, consistent names for the same concept across endpoints.
- **Pagination:** every list endpoint paginates, has a documented maximum page size, a stable sort, and a cursor or next-link. Prefer cursors for data that changes.
- **Errors:** one error shape everywhere, with a machine-readable code, a human message, and a field pointer for validation errors. Status codes match the cause (400 vs 422, 401 vs 403, 404 vs 409).
- **Idempotency:** PUT and DELETE are safe to retry. POST that creates or charges accepts an idempotency key.
- **Versioning:** version in one place only. A deprecation path exists.
- **Auth:** each endpoint states its required scope. Authorization checks the object, not only the caller's login. Responses expose no fields the caller should not see.

### Severity

- **Blocker:** breaks existing clients, or an auth gap.
- **Major:** inconsistent or unsafe contract that is costly to change after release.
- **Minor:** naming and style.

## Validation

Before you report, check that every endpoint in the inventory has a verdict on each checklist item, and that every Blocker names the client behavior that breaks.

## Gotchas

- These changes break clients: removing or renaming a field, narrowing a type, making an optional request field required, adding a value to a response enum that clients switch on, changing a default, tightening validation, changing a status code.
- Adding an optional response field is not breaking. Do not flag it.
- Do not demand a new version for a compatible change.
- Offset pagination on a mutating list skips or repeats items. Flag it as Major.
- A 200 response carrying an error body is a Major finding.
- Do not report style preferences as Major. Match the API's existing convention before you apply a textbook one.

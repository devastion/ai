---
name: security-audit
description: Audit code, configuration or a diff for security vulnerabilities, OWASP Top 10 risks and exposed secrets without changing the workspace. Use when the user asks about security, vulnerabilities or a security review.
---

# security-audit

Leave the workspace exactly as you found it. Report any secret you find by file and line, never by value.

1. Establish the scope and map the attack surface: entry points (HTTP routes, CLI arguments, files, environment,
   messages), trust boundaries, authentication, stored data, and outbound calls.
2. Trace untrusted input from each entry point to where it is used: queries, shell commands, file paths, templates,
   deserialisers, redirects, logs.
3. Work through [the OWASP checklist](references/owasp.md) for the code in scope. Check dependency manifests and
   lockfiles for known-vulnerable or unpinned packages with the project's audit tool when one exists.
4. Keep a finding only when you can describe a concrete path from attacker input to impact. Rate it by exploitability
   and impact: critical, high, medium, low.
5. Report findings by severity. For each: file and line, the attack path, the impact, and a specific fix. Close with
   the scope covered, what you could not assess, and any secrets that need rotating.

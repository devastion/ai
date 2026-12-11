# OWASP Top 10:2025 checklist

1. **Broken access control**: every action checks the caller's permission server-side; no IDOR; no path traversal;
   CORS and SSRF limits.
2. **Security misconfiguration**: no debug mode, default credentials, verbose errors or permissive headers in
   production config.
3. **Software supply chain failures**: dependencies pinned through a lockfile, from trusted sources, without known
   vulnerabilities; build scripts do not fetch unverified code.
4. **Cryptographic failures**: TLS for data in transit; strong, current algorithms; no hardcoded keys; passwords
   hashed with a slow KDF.
5. **Injection**: SQL, shell, template, LDAP and header input is parameterised or escaped; no `eval` on input.
6. **Insecure design**: rate limits, abuse cases and trust boundaries considered in the design, not patched on.
7. **Authentication failures**: brute-force protection, secure session handling, credential storage, MFA where
   expected.
8. **Software or data integrity failures**: signed or verified updates and artifacts; no unsafe deserialisation of
   untrusted data.
9. **Security logging and alerting failures**: security events logged without secrets or personal data; failures are
   detectable.
10. **Mishandling of exceptional conditions**: errors fail closed; exceptions do not leak internals or skip checks.

Also check for secrets committed to the repository or written to logs.

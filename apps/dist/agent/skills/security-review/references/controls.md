# Defensive control checklist

| Boundary      | Evidence to look for                                                                        |
| ------------- | ------------------------------------------------------------------------------------------- |
| Object access | Server checks principal, tenant, object and operation on every path                         |
| Files         | Trusted root, link policy, final handle identity, restrictive creation and safe replacement |
| Process       | Fixed executable, separate arguments, option termination, minimal environment and deadline  |
| External data | Explicit destination, redacted requests and bounded response handling                       |
| Credentials   | No raw secrets in arguments, errors, traces or durable reports                              |
| Delegation    | Explicit scope, no implicit tools, no unrelated transcript or authority inheritance         |

A local allowlist is not process isolation. A preflight path check is not a
stable handle. Ask which component can change the resource between checks.

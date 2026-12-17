---
name: security-review
description: Review defensive controls for authorization, secret handling, untrusted inputs, filesystem access and subprocess permissions. Use for a bounded trust review, not general code quality or active probing.
---

# Review an authority boundary

1. Bound the principal, protected resource, permitted operation and deployment
   assumptions. Identify what the caller can actually influence. Use the
   [boundary worksheet](assets/boundary.md) for multi-stage requests.
2. Trace the value from input through parsing, normalization, authorization and
   final use. Check enforcement at the operation, not just UI visibility or type
   declarations. Follow aliases, retries, defaults and fallback paths.
3. Consult the [control checklist](references/controls.md) for relevant sinks.
   Account for logs, telemetry, child environments and error payloads as outputs.
4. Identify controls already in place. Separate confirmed gaps from assumptions
   about deployment. Describe impact without collecting secrets, constructing
   exploits, probing services or modifying data.
5. Return the narrowest preventive change and a benign local assertion with
   synthetic inputs. Preserve explicit approval and deny-by-default behavior.

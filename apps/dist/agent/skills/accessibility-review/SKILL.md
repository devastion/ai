---
name: accessibility-review
description: Audit web interfaces for keyboard access, focus, accessible names, semantics, announcements and visual barriers. Use for accessible interaction and form errors, not general styling or terminal keybindings.
---

# Follow the task without relying on one input or sense

Start with a user task and the rendered elements where available. Trace the
path from entry to completion, including failure, cancellation and repeated
use. Separate source findings from behavior that needs a browser or assistive
technology.

- Inspect computed role, name and state. Prefer native controls. Check label
  associations, duplicate IDs, icon buttons and whether a visible label agrees
  with the accessible name. A placeholder disappears on input.
- Trace Tab and reverse Tab, visible focus, activation and the expected keys
  for the widget. Check how a dialog receives focus, contains it while modal,
  closes and restores focus when the original trigger has disappeared.
- For errors, identify the affected field, link the recovery text and make
  dynamic changes discoverable without repeated announcements. Check pending
  and disabled states as well as success.
- Check information conveyed only by color, contrast against actual
  backgrounds, zoom, reflow, touch and reduced motion where relevant.

Report the blocking step, affected users, location, smallest fix and how to
retest it. State the tested scope. Avoid claiming full compliance from a
snippet or automated scan. Verify version-specific criteria before citing them.

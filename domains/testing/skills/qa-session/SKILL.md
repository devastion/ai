---
name: qa-session
description: Run a manual QA session as a Markdown checklist of scenarios with pass, fail, blocked or pending statuses and attached evidence (notes, screenshots, check output), then export a report. Use when tracking hands-on verification across many steps, not planning an exploratory charter or filing a single defect.
---

# Keep the checklist in a file

1. Start one session file, by default `qa/<date>-<topic>.md` in the working
   directory, from the [template](assets/session.md). Leave it untracked
   unless the user asks to commit it. When a session file already exists,
   read it and continue it.
2. Add each scenario as a numbered row with status `pending`. One scenario is
   one observable outcome a person could check.
3. After checking a scenario, set its status and a one-line observation.
   `pass` and `fail` need evidence; `blocked` names what blocked it. Change a
   status only with new evidence, and keep the earlier evidence lines.
4. Record evidence under the scenario's number in the evidence log, with a UTC
   time and a kind:
   - `note`: what was seen, in plain words.
   - `screenshot`: a relative path to a local image file. Reference it, never
     copy or embed it.
   - `check`: the command, its exit code and the shortest output excerpt that
     shows the result. Evidence is a snapshot: rerun the check after the code
     changes.
5. Export by updating the summary counts and writing the report the user asked
   for, or the session file itself. Every scenario still `pending` is listed
   as unverified. Hand confirmed failures to `defect-reporting`.

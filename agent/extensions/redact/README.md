# redact

Replaces secrets in tool results with placeholders before the model sees them and before they are saved in the session file. `guard` stops the agent reading secret files; `redact` catches secrets that leak anyway, through `env`, logs, error messages or config dumps.

**This is a best-effort filter.** It cannot guarantee that no secret ever leaks. It does not touch your own messages, images or binary content, or secrets in files the agent writes.

## What counts as a secret

Built at `session_start`, rebuilt by `/redact reload`:

- **Environment:** values of `process.env` variables whose name contains (case-insensitive) `TOKEN`, `SECRET`, `KEY`, `PASSWORD`, `PASSWD`, `PASS`, `CREDENTIAL`, `AUTH` or `PRIVATE`, when the value has at least `minValueLength` characters.
- **`.env` files:** values from `<cwd>/.env` and `<cwd>/.env.*` (not `.example`, `.sample`, `.template`), parsed as `KEY=value`. The extension reads them; the model never sees them.
- **Token formats** (`src/patterns.ts`): GitHub, AWS access key IDs, Slack, Stripe, Google API keys, OpenAI, Anthropic, npm, JWTs, PEM private key blocks, and passwords in URLs (`scheme://user:password@host`; only the password is replaced).

Values in `allow` are never redacted.

## Placeholders

`[REDACTED:<kind>]`, where kind is `env:<NAME>`, `dotenv:<NAME>` or a pattern id (`github-token`, `jwt`, `private-key`, `url-password`, …).

## Behaviour

- `tool_result`: redacts every text block (and strings in `structuredContent`). `details` and `isError` are never changed. Returns nothing when nothing matched.
- `context`: redacts tool-result messages before each model call, for sessions saved before the extension existed. The session file is not changed.
- `tool_call`: blocks `write` and `edit` whose new text contains `[REDACTED:`.
- `agent_settled`: appends `redact:count` entries `{ kind, n }` (running count per kind, never values) when a count changed.

## Commands

- `/redact`: known secret values by source, redactions this session by kind, allow list size. Never values.
- `/redact reload`: rebuild the secret list (and re-read the config).
- `/redact test <text>`: show the text after redaction. The text is not saved or counted.

## Configuration

Global only: `redact.json` in the agent directory.

```json
{ "enabled": true, "envNames": { "add": [] }, "patterns": { "add": [] }, "allow": [], "minValueLength": 8, "scanDotenv": true }
```

`patterns.add` entries are a regex source string (id `custom-<n>`) or `{ "id": "...", "regex": "..." }`. Invalid regexes are dropped with one warning.

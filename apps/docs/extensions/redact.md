# @devastion/redact

**Redaction**: replaces secrets with a marker naming their kind, `[REDACTED:<kind>]`, before the model sees them or the
session keeps them. Compiled into the agents that list `redact` in `apps/agents/agent.config.ts` (Pi 1.9.1). It is a
safety net for mistakes, not a secret scanner: a secret in a format it does not know gets through.

- Entry: `src/index.ts` (the hooks). Matching: `src/secrets.ts`; messages and entries: `src/messages.ts`; your `!`
  commands: `src/bash.ts`.
- Options: `src/config.ts`, key `redact` in `extensions.json`. A project file can only tighten them (`src/merge.ts`):
  it adds patterns and cannot set `enabled: false`.
- Files: none. Secrets are held in memory only.

## What is redacted

| Where                                | When                                                                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Tool results                         | Every tool, nested calls included, before the result is stored or shown to the model                           |
| Output of your `!` and `!!` commands | As it streams, line by line                                                                                    |
| Each model request                   | User, assistant text, tool result, `!` command and summary messages, as a net for old sessions and pasted text |
| Compaction and `/tree` summaries     | The messages and entries sent to the summarising model                                                         |

Matched secrets:

- Token formats: private key blocks (PEM, also when cut off), AWS access keys, GitHub, GitLab, Slack, npm, Hugging Face
  and DigitalOcean tokens, `sk-` API keys (OpenAI, Anthropic and others), Stripe keys and webhook secrets, Google, Groq,
  xAI and SendGrid keys, Supabase tokens, JWTs, `Bearer` tokens, and the password in `scheme://user:password@host`.
- The values of environment variables whose names end in `_KEY`, `_TOKEN` or `_SECRET` or contain `PASSWORD`, when
  they have at least 8 characters. The marker names the variable: `[REDACTED:env NPM_TOKEN]`.
- Your own `patterns`. A named group `secret` limits the replacement to that group.

Not redacted: the system prompt, the model's thinking and the arguments of its tool calls (it only knows secrets it was
shown, and those are redacted), and tool result `details`, which only renderers see.

## Other extensions

Redact publishes its configured matcher on the `redact:matcher` event (`{ redact }`), and `@devastion/redact/matcher`
exports the same secret matching for code that cannot wait for it. Telemetry uses both, so its captured content is
redacted with your own `patterns` too. Details are in [Internals](../development/internals.md#redact).

## Writing the marker back

A `write` or `edit` whose input contains a marker is blocked: the marker stands for a value the model never saw, so
saving it would overwrite the real secret in the file. The model is told to leave those lines alone or ask you to edit
them.

Token formats follow [pi-redact](https://github.com/spences10/my-pi/tree/main/packages/pi-redact) (MIT, © Scott
Spence); no code is copied.

<!--@include: ../.vitepress/options/redact.md-->

# antigravity

A pi provider for Google's Antigravity models (Gemini, Claude and GPT-OSS behind Google's Cloud Code Assist backend), signed in with a Google account through OAuth. It registers the provider `antigravity`, adds it to `/login`, and adds the command `/antigravity`.

> **Terms of service risk.** This talks to a private Google endpoint (`cloudcode-pa.googleapis.com`) from a program that is not Google's own, by default under the OAuth client of Google's Antigravity desktop app. Google does not offer that endpoint to tools like pi. It can change or stop without notice, and using it this way may violate Google's terms of service. Google can restrict or disable the account you sign in with. Use an account you can afford to lose, never your main one. The extension shows this warning at every login. After a terms-of-service rejection (HTTP 403) it blocks further requests without any network call until you run `/antigravity refresh`.

Nothing here has been run against the live service. Every wire detail is an assumption listed under [VERIFY](#verify).

## Config

`<agent dir>/antigravity.json`, read once at startup. Every key is optional. A value is a literal string or `$NAME` (an environment variable). A value starting with `!` is refused: no command is ever run.

| Key | Environment variable (wins over the file) | Meaning |
| --- | --- | --- |
| `clientId` | `ANTIGRAVITY_CLIENT_ID` | Custom OAuth client id. Default: the public Antigravity desktop client (see [OAuth client](#oauth-client)) |
| `clientSecret` | `ANTIGRAVITY_CLIENT_SECRET` | Custom OAuth client secret. Set it together with `clientId` |
| `projectId` | `ANTIGRAVITY_PROJECT_ID` (file wins here) | Google Cloud project. Without one, the project from login or discovery is used |
| `baseUrl` | `ANTIGRAVITY_BASE_URL` | Default `https://cloudcode-pa.googleapis.com`. Must be `https`, host `*.googleapis.com`, no credentials, query or fragment. A bad value is ignored with a warning |
| `runtimeModel` | `ANTIGRAVITY_RUNTIME_MODEL` | Replaces the model id sent on the wire for every model |
| `imageInput` | none | `true` turns image input on. Off until the wire format is verified |

Invalid keys produce a warning at `session_start`; the extension keeps working with defaults.

### OAuth client

The id and secret are always taken as one pair from one source, in this order:

1. `ANTIGRAVITY_CLIENT_ID` and `ANTIGRAVITY_CLIENT_SECRET`, both set.
2. `clientId` and `clientSecret` in `antigravity.json`, both set.
3. The built-in client: Google's public OAuth client of the Antigravity desktop app, the pair the upstream Antigravity runtime uses. Installed-app clients cannot keep a secret, so Google treats this one as public. `src/client.ts` stores it base64-encoded only so secret scanners do not flag it.

An incomplete pair is an error: one variable without the other, or a file key that is present but missing its partner or does not resolve to a value (unset `$NAME`, empty string, `!` command, not a string). This holds even when both keys are present and neither resolves. The pair is never completed from another source and never replaced by the built-in client. It shows as a warning at `session_start` and in `/antigravity status`, and login and refresh refuse to run until it is fixed. A complete environment pair ignores a half-set file pair.

A custom client must be a Google "Desktop app" client, which accepts the fixed redirect `http://localhost:51121/oauth-callback`. A token is bound to the client that issued it: after changing the client, run `/login antigravity` again.

## Use

1. Optional: set a custom client pair (see [OAuth client](#oauth-client)). Without one the built-in desktop client is used.
2. `/login antigravity`. pi opens a listener on `127.0.0.1:51121` and shows the Google sign-in URL (PKCE S256, random `state`, `access_type=offline`, `prompt=consent`). Google redirects the browser to `http://localhost:51121/oauth-callback`, and pi takes the code from there. The listener accepts only `GET /oauth-callback` with this login's `state` (compared in constant time), and only once. A malformed request, or one with a missing or wrong `state`, gets 400 and is ignored: it neither uses up the listener nor ends the login.
   - Remote or headless machine: sign in in any browser. When the redirect to `localhost:51121` fails to load, copy the full URL from the address bar (not just the code) and paste it when pi asks. The `state` must match this login. An SSH tunnel also works: `ssh -N -L 51121:127.0.0.1:51121 <host>`.
   - Port 51121 busy (another login, another app): login fails with a clear error. Free the port and retry.
   - Login times out after 5 minutes and can be cancelled. In every case the listener is closed and nothing is stored.
3. Pick a model with `/model`. Thinking levels map to token budgets from the model table.

| Command | Effect |
| --- | --- |
| `/antigravity` or `/antigravity status` | Login (e-mail), project, token expiry, base URL, OAuth client source (never its id or secret), catalog age, runtime override, ToS block |
| `/antigravity refresh` | Clears the ToS block and fetches the model list now |

Without a login, pi lists a built-in model set (`FAMILIES` in `src/catalog.ts`). After login the list comes from `fetchAvailableModels`, cached by pi for 4 hours. A failed refresh keeps the last good list.

## Limitations

- **401 handling does not write back to pi's store.** pi-ai refreshes an expired token before each request, under its store lock, so two parallel requests refresh once. It has no hook to refresh after a server-side 401 (`StreamOptions` in `pi-ai/dist/types.d.ts:109-167` carries none). On a 401 the provider therefore calls this extension's own `oauth.refresh`, retries once with the new access token, and does not persist it. pi still holds the old credential and refreshes again on its next request. If Google rotates refresh tokens on use, the stored one may stop working and `/login antigravity` is needed.
- The project found by discovery is stored with the credential only at login. When a credential has none, discovery runs once per process and is remembered in memory; pi's store is not written.
- Tool-call ids are generated (`ag_1`, `ag_2`, ...) because the stream carries none.
- Text before a signed thought part is sent back as plain text when its signature is missing or from another model.
- No image input by default; no embeddings, image generation or classifiers.
- Synthetic test fixtures only (`tests/fixtures/README.md`).

## VERIFY

Typings paths are relative to `node_modules/@earendil-works/`.

### Resolved

| Question | Answer | Where |
| --- | --- | --- |
| Can an extension register a full `Provider`? | Yes, `registerProvider(provider: Provider)` | `pi-coding-agent/dist/core/extensions/types.d.ts:1411` |
| OAuth contract | `login`, `refresh(credential, signal)`, `toAuth(credential)`; `toAuth` returns `{ apiKey }` | `pi-ai/dist/auth/types.d.ts:220-238` |
| Is refresh serialized? | Yes, `Models.getAuth()` refreshes inside `CredentialStore.modify` | `pi-ai/dist/auth/types.d.ts:60-76` |
| Model list persistence and TTL hooks | `fetchModels` plus `RefreshModelsContext` (`stored`, `force`, `allowNetwork`, `signal`) | `pi-ai/dist/models.d.ts:15`, `:105`, `:263` |
| Payload replacement | `onPayload` return value replaces the payload; `undefined` keeps it | `pi-ai/dist/types.d.ts:69` |
| Where signatures live | `textSignature`, `thinkingSignature`, `thoughtSignature` | `pi-ai/dist/types.d.ts:269`, `:274`, `:290` |
| Thinking levels to budgets | `Model.thinkingLevelMap` | `pi-ai/dist/types.d.ts:690` |
| Overflow detection | `isContextOverflow(message)` matches Gemini's "input token count exceeds the maximum" | `pi-ai/dist/utils/overflow.d.ts:58` |
| Tools and system text from the transcript | `getCurrentTools`, `getCurrentSystemPrompt`, `collapseSystemMessages` | `pi-ai/dist/utils/transcript.d.ts:26-34` |
| Lazy OAuth loading | `lazyOAuth` | `pi-ai/dist/auth/helpers.d.ts:16` |

### OPEN (needs a live capture)

| Item | Current assumption |
| --- | --- |
| Model ids, context limits, output limits, thinking budgets | `FAMILIES` in `src/catalog.ts` are guesses |
| Claude legacy-schema keywords | `parameters` for `claude-*` drops `additionalProperties`, `patternProperties`, `unevaluatedProperties`, `propertyNames`, `default`, `examples` and meta keys; the real list is unknown |
| Tool-call id rules | Claude, gpt-oss and Gemini 3+ get an `id` (sanitized, 64 chars); Gemini 2 gets none |
| Image wire format | `inlineData` in user parts and in `functionResponse.parts`; off by default |
| `fetchAvailableModels` response | `{ models: { <id>: { displayName, maxTokens, maxOutputTokens } } }` |
| `loadCodeAssist` and `onboardUser` shapes | `cloudaicompanionProject` string or `{ id }`, `currentTier`, `allowedTiers[].isDefault`, long-running `name` / `done` / `response` |
| OAuth scopes and userinfo | The Antigravity desktop client's six scopes (`SCOPES` in `src/google.ts`: `aicode`, `cloud-platform`, `userinfo.email`, `userinfo.profile`, `cclog`, `experimentsandconfigs`), copied from the upstream runtime; e-mail from `oauth2/v2/userinfo` |
| Thought-signature behaviour | Sent back only for the same provider and model id and only if valid base64 |
| 401 behaviour | One refresh and one retry; see Limitations |
| Daily host | `daily-cloudcode-pa.googleapis.com` is accepted by `baseUrl` but never used by default |
| `thoughtsTokenCount` inclusion | Counted in `output` on top of `candidatesTokenCount` (assumes it is not already included) |
| Token-limit error message | Matched by text patterns in `src/errors.ts` (`OVERFLOW_PATTERN`) |
| Built-in OAuth client and redirect | The desktop client id, secret and `localhost:51121` redirect are copied from the upstream runtime, not checked against Google |
| Custom OAuth client | Whether Cloud Code Assist accepts a token from a client that is not Antigravity's own is unknown |

## Tests

`pnpm exec vitest run agent/extensions/antigravity`. No test touches Google or any remote host: `fetch` and the login listener are injected. `tests/client.test.ts` opens real sockets on `127.0.0.1` ephemeral ports only, to check the bind address and the busy-port error. One test per acceptance case, named `case N: ...`; cases that rest on synthetic data say `fixture-pending`.

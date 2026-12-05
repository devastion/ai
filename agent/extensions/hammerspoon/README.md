# Hammerspoon bridge

Connects Pi sessions to the Hammerspoon PiBridge, PiTitleMap and PiBeacon Spoons. It is the port of
the dotfiles `hs-bridge` extension (`~/nix-config/dotfiles/config/hammerspoon2/pi-extensions/hs-bridge/`).
The bridge uses HTTP on loopback with a shared token. You start the Spoons separately; loading this
extension does not start them.

## Manual cutover: read before you rebuild

> **Warning:** this extension activates automatically. Every build of this repo (the pi-bolt
> package with compiled-in extensions, the `pi-bolt-extensions` package, and the home-manager
> `extensions` setting) includes every folder under `agent/extensions/`, so this one loads in every
> Pi session with no opt-in. Disable the legacy dotfiles `hs-bridge` loader **before** you install
> a build that contains this extension.

The two extensions compute the same session ID from the session file. Loaded together, they
register, poll, post events and set the title for the same session twice, and each one's shutdown
deletes the other's registration.

Cut over in this order:

1. Find every place that loads the legacy copy: `-e`/`--extension` flags or aliases, the
   `extensions` list in `settings.json`, `extensions/` and packages under the effective agent
   directory (`PI_CODING_AGENT_DIR`, default `~/.pi/agent`), and project `.pi/` folders.
2. Remove those entries. Keep the source folder until the cutover and a rollback are verified.
3. Quit or `/reload` every running Pi session, so no old instance stays registered.
4. Install the new build. Start one session and check that the bridge lists it once.
5. Check that the PiBridge Spoon you started is the one that writes `~/.pi/agent/hs-bridge.json`;
   Hammerspoon's main configuration may start a different bridge.

To roll back, remove this extension from the build (or install a build without it) and restore the
legacy loader. Never run both. The `notify` extension may show desktop notifications on its own,
independent of PiBeacon.

## Configuration

PiBridge writes `~/.pi/agent/hs-bridge.json`:

```json
{
  "port": 47321,
  "token": "<64-character-hex-token>",
  "features": { "beacon": true, "titlemap": true }
}
```

Do not commit or share the real token. The client reads the port and token again on each
registration attempt. It reads `features` once, when the extension loads: reload Pi to apply a
change. A feature is on unless it is exactly `false`. The path is fixed and does not follow
`PI_CODING_AGENT_DIR`.

## PiDesk

PiDesk is off unless `features.desk` is exactly `true` and the current project's
`.pi/hs-desk.json` exists. Reload Pi after changing either file. The project config may contain
`{"allowScreenshots": true, "allowClipboard": true}`; each permission defaults to false.
Screen capture and OCR share a session confirmation, separate from clipboard confirmation; without
an interactive UI they are denied. The extension registers `desk_screenshot_window`,
`desk_screenshot_screen`, `desk_ocr`, `desk_read_clipboard`, `desk_ask_user`, and `desk_notify`.
Capture paths are under `.pi/desk/` in the project. These tools require a PiDesk-compatible
Hammerspoon bridge; screenshots and clipboard contents may contain sensitive information.

## Security

- **No listener authentication.** Inherited from the source protocol. The client sends the token
  to whatever process listens on `127.0.0.1:<port>` and cannot tell whether that process is
  PiBridge. A local process that binds the port first, or after PiBridge stops, receives the
  token, session metadata (cwd, name, model, pid) and run events, and can send inbox commands.
  Fixing this needs a server-side change, such as a response proof or a Unix socket with
  restricted permissions. Treat the token as a credential for every local user and process.
- **Requests stay on loopback.** The client connects only to `127.0.0.1`, ignores proxy
  environment variables and follows no redirects, so the token and bodies are not forwarded.
- **Response size limit.** The client reads at most 1 MiB of an inbox or RPC body
  (`MAX_RESPONSE_BYTES`). A larger body is cancelled, which closes the connection, and is treated
  as an outage or an RPC error. The source had no limit. Error and log messages never contain body
  or config contents. A Content-Length over the limit is rejected before the body is read.
  Registration, event and `DELETE` replies are status-only: the client drops their body as it
  arrives and closes the connection after 64 KiB (`MAX_DISCARDED_BYTES`).
- **Terminal title.** Control characters (C0, DEL, C1) in the directory name are replaced with
  spaces before the title is set, so a directory name cannot inject terminal escape sequences.
  Pi's terminal layer does the same.
- **Inbox commands.** Malformed entries and unknown command types are skipped with a fixed
  warning that does not include them. No command handlers are registered by default;
  `registerCommandHandler` is for future features.

## Shutdown and reload race

On `session_shutdown` the extension stops its loops, resets the title to `pi`, waits up to one
second for in-flight registration and event requests, then sends `DELETE` with a one-second
timeout. When a registration with a changed config is in flight after an earlier one succeeded
elsewhere, it sends `DELETE` to both endpoints in parallel. Pi awaits this before it loads the replacement instance, so a normal reload deletes the
old registration before the new one registers. A second shutdown during the wait awaits the same
cleanup. A hung bridge can therefore delay shutdown by about two seconds.

A race remains, and the client cannot remove it. Both instances use the same session ID. If an old
request or the `DELETE` reaches the server after its client-side timeout, and after the replacement
has registered, it acts on the new registration. Cancelling on the client does not undo a request
the server already received. With the current PiBridge Spoon (checked by reading its source, not
by a live test):

- A late `DELETE` removes the new registration and drops its queued inbox commands. It also ends
  the new instance's long poll; the next poll gets HTTP 400, and the client registers again after
  a one-second backoff. Events sent in that gap are rejected and retried.
- A late registration `POST` overwrites the new entry with the old `startedAt`.
- A late event `POST` can set a wrong state, such as `working` after the run ended.

Fixing this needs server-side ownership or ordering, such as a per-instance token or a generation
number in the protocol. `tests/lifecycle.test.ts` documents the race.

## Tests

```sh
pnpm exec vitest run agent/extensions/hammerspoon
```

The tests run a local HTTP server in place of PiBridge. They do not exercise Hammerspoon or its
Spoons.

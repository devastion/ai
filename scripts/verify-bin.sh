#!/usr/bin/env bash
# Checks the built agents (apps/agents/dist/<name>/<name>) against apps/agents/agent.config.ts. Per agent: the runtime
# (pi-bolt: the AOT image is registered; pi: stock Bun runs), the branding read from the output package.json, the bundled
# settings layer, extensions.schema.json, and with hello-world: the XDG directory matrix, /hello, config file
# permissions, the extensions.json layers (bundled, user, XDG user, trusted and untrusted project, invalid values, invalid
# JSON, unknown keys, /hello config sources) and live reload in an RPC session (create, write, atomic replace).
# Every case runs in a clean environment (env -i) with its own temporary HOME, removed on exit.
# Usage: scripts/verify-bin.sh [--agent <name>]... [--all]     (default: every agent)
set -euo pipefail

usage() { echo "usage: scripts/verify-bin.sh [--agent <name>]... [--all]" >&2; }

AGENT_ARGS=()
ALL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --) ;; # `vp run verify -- --agent x` passes the -- on
    --agent)
      [[ $# -ge 2 && "$2" != -* ]] || {
        usage
        exit 2
      }
      AGENT_ARGS+=(--agent "$2")
      shift
      ;;
    --all) ALL=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage
      exit 2
      ;;
  esac
  shift
done
[[ -z "$ALL" || ${#AGENT_ARGS[@]} -eq 0 ]] || {
  echo "error: --all and --agent exclude each other" >&2
  exit 2
}

ROOT="$(git rev-parse --show-toplevel)"
DIST="$ROOT/apps/agents/dist"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
RESOLVED="$TMP/resolved.json"
node "$ROOT/apps/agents/scripts/resolve-config.ts" "${AGENT_ARGS[@]}" > "$RESOLVED"
# field EXPR [NAME]: a value from the resolved config (JavaScript over `r`, the resolved JSON, and `a`, agent NAME).
field() {
  node -e 'const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const a = r.agents.find((x) => x.name === process.argv[3]);
const v = eval(process.argv[2]);
console.log(Array.isArray(v) ? v.join("\n") : typeof v === "object" ? JSON.stringify(v) : v ?? "");' "$RESOLVED" "$@"
}

FAILED=0
pass() { printf 'PASS %s\n' "$1"; }
skip() { printf 'SKIP %s\n' "$1"; }
fail() {
  printf 'FAIL %s\n' "$1"
  [[ -z "${2:-}" ]] || printf '%s\n' "$2" | sed 's/^/     /'
  FAILED=1
}
mode() { stat -c %a "$1" 2> /dev/null || stat -f %Lp "$1"; }
newhome() { mktemp -d "$TMP/home.XXXXXX"; }

# run_in DIR HOME [VAR=value...] -- ARGS...: the binary in a clean environment, from DIR. A dummy API key only satisfies
# print mode's "a model is available" check: /hello is an extension command and runs before any request.
run_in() {
  local dir="$1" home="$2"
  shift 2
  local vars=()
  while [[ "$1" != -- ]]; do
    vars+=("$1")
    shift
  done
  shift
  (cd "$dir" && env -i HOME="$home" PATH=/usr/bin:/bin TERM=dumb ANTHROPIC_API_KEY=dummy-not-a-credential PI_OFFLINE=1 \
    "${vars[@]}" "$BIN" "$@" 2>&1)
}
run() { run_in "$1" "$@"; }

# rpc BIN HOME MODE: drives an RPC session. MODE state: prints the thinking level. MODE live: rewrites
# <HOME>/<CONFIG_DIR>/extensions.json three ways and prints a PASS or FAIL line for each.
rpc() {
  node - "$@" "$CONFIG_DIR" <<- 'NODE'
		const { spawn } = require("node:child_process");
		const fs = require("node:fs");
		const [bin, home, mode, configDir] = process.argv.slice(2);
		const child = spawn(bin, ["--mode", "rpc"], {
			cwd: home,
			env: { HOME: home, PATH: "/usr/bin:/bin", TERM: "dumb", ANTHROPIC_API_KEY: "dummy-not-a-credential", PI_OFFLINE: "1" },
		});
		const waiters = [];
		let buffer = "";
		child.stdout.on("data", (data) => {
			buffer += data;
			for (let i; (i = buffer.indexOf("\n")) >= 0; ) {
				const line = buffer.slice(0, i);
				buffer = buffer.slice(i + 1);
				let message;
				try { message = JSON.parse(line); } catch { continue; }
				for (const waiter of [...waiters]) if (waiter.test(message)) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(message); }
			}
		});
		const wait = (test, ms) => new Promise((resolve) => {
			const waiter = { test, resolve };
			waiters.push(waiter);
			setTimeout(() => { const i = waiters.indexOf(waiter); if (i >= 0) { waiters.splice(i, 1); resolve(undefined); } }, ms);
		});
		const state = async () => {
			const answer = wait((m) => m.id === "state", 15000);
			child.stdin.write('{"id":"state","type":"get_state"}\n');
			return answer;
		};
		const notified = (text, ms) => wait((m) => m.type === "extension_ui_request" && m.method === "notify" && String(m.message).includes(text), ms);
		(async () => {
			const ready = await state();
			if (!ready) { console.log("FAIL rpc session did not start"); child.kill(); process.exit(1); }
			if (mode === "state") { console.log(ready.data?.thinkingLevel); child.kill(); return; }
			const dir = `${home}/${configDir}`;
			const file = `${dir}/extensions.json`;
			fs.rmSync(file, { force: true });
			const cases = [
				["create", "LiveCreate", (body) => fs.writeFileSync(file, body)],
				["write", "LiveWrite", (body) => fs.writeFileSync(file, body)],
				["atomic replace", "LiveAtomic", (body) => { fs.writeFileSync(`${dir}/.extensions.json.tmp`, body); fs.renameSync(`${dir}/.extensions.json.tmp`, file); }],
			];
			let failed = 0;
			for (const [label, greeting, write] of cases) {
				const started = Date.now();
				const seen = notified(`"${greeting}"`, 2000);
				fs.mkdirSync(dir, { recursive: true });
				write(JSON.stringify({ "hello-world": { greeting } }));
				if (await seen) console.log(`PASS live reload: ${label} (${Date.now() - started} ms)`);
				else { console.log(`FAIL live reload: ${label} (no notification within 2 s)`); failed = 1; }
			}
			child.kill();
			process.exit(failed);
		})();
	NODE
}

# check_case LABEL CONFIG DATA STATE CACHE HOME [VAR=value...]: /hello paths prints the four directories, the extension
# folder is <data>/extensions/hello-world, and every file the run wrote is under one of those directories.
check_case() {
  local label="$1" config="$2" data="$3" state="$4" cache="$5" home="$6"
  shift 6
  local out expected stray file
  out="$(run "$home" "$@" -- --print "/hello paths")" || {
    fail "$label: /hello paths exits 0" "$out"
    return
  }
  expected="config: $config
data: $data
state: $state
cache: $cache
extension: $data/extensions/hello-world"
  if [[ "$(grep -cxF -f <(printf '%s\n' "$expected") <<< "$out")" -eq 5 ]]; then
    pass "$label: resolved directories"
  else
    fail "$label: resolved directories" "expected:
$expected
got:
$out"
  fi
  if [[ -f "$data/extensions/hello-world/greetings.json" ]]; then
    pass "$label: greetings.json in <data>/extensions/hello-world"
  else
    fail "$label: greetings.json in <data>/extensions/hello-world"
  fi
  stray=""
  while IFS= read -r file; do
    case "$file" in
      "$config"/* | "$data"/* | "$state"/* | "$cache"/*) ;;
      *) stray+="$file"$'\n' ;;
    esac
  done < <(find "$home" -type f)
  if [[ -z "$stray" ]]; then pass "$label: files only in the resolved directories"; else fail "$label: files only in the resolved directories" "$stray"; fi
  if [[ ! -e "$home/$CONFIG_DIR/agent" && ! -e "$home/.pi" ]]; then
    pass "$label: no ~/$CONFIG_DIR/agent, no ~/.pi"
  else
    fail "$label: no ~/$CONFIG_DIR/agent, no ~/.pi" "$(ls -d "$home/$CONFIG_DIR/agent" "$home/.pi" 2> /dev/null)"
  fi
}

# expect LABEL OUTPUT PATTERN...: every fixed-string PATTERN is a line of (or, with a leading ~, appears in) OUTPUT.
expect() {
  local label="$1" out="$2" pattern
  shift 2
  for pattern in "$@"; do
    if [[ "$pattern" == "~"* ]]; then
      grep -qF -- "${pattern#\~}" <<< "$out" || {
        fail "$label" "missing: ${pattern#\~}
got:
$out"
        return
      }
    else
      grep -qxF -- "$pattern" <<< "$out" || {
        fail "$label" "missing line: $pattern
got:
$out"
        return
      }
    fi
  done
  pass "$label"
}

verify_extensions_json() {
  local h out user
  # No files: the schema defaults, overridden by the agent's bundled defaults.
  h="$(newhome)"
  out="$(run "$h" -- --print "/hello config")" || true
  expect "extensions.json: no files -> bundled defaults" "$out" "  greeting: \"$GREETING\" ($GREETING_SOURCE)" \
    "  showPaths: true (default)"

  h="$(newhome)"
  user="$h/$CONFIG_DIR/extensions.json"
  mkdir -p "$h/$CONFIG_DIR"
  echo '{"hello-world": {"greeting": "FromUser"}}' > "$user"
  out="$(run "$h" -- --print "/hello")" || true
  expect "extensions.json: user file ~/$CONFIG_DIR overrides the bundled defaults" "$out" "FromUser from $NAME"
  out="$(run "$h" -- --print "/hello config")" || true
  expect "/hello config: source of each value" "$out" '  greeting: "FromUser" (user)' '  showPaths: true (default)' \
    "  user: $user"

  h="$(newhome)"
  mkdir -p "$h/xc/$XDG_NAME" "$h/$CONFIG_DIR"
  echo '{"hello-world": {"greeting": "FromXdg"}}' > "$h/xc/$XDG_NAME/extensions.json"
  echo '{"hello-world": {"greeting": "NotRead"}}' > "$h/$CONFIG_DIR/extensions.json"
  out="$(run "$h" XDG_CONFIG_HOME="$h/xc" -- --print "/hello")" || true
  expect "extensions.json: user file at \$XDG_CONFIG_HOME/$XDG_NAME" "$out" "FromXdg from $NAME"

  h="$(newhome)"
  mkdir -p "$h/$CONFIG_DIR" "$h/proj/$CONFIG_DIR"
  echo '{"hello-world": {"greeting": "FromUser"}}' > "$h/$CONFIG_DIR/extensions.json"
  echo '{"hello-world": {"greeting": "FromProject"}}' > "$h/proj/$CONFIG_DIR/extensions.json"
  out="$(run_in "$h/proj" "$h" -- --approve --print "/hello")" || true
  expect "extensions.json: project file wins in a trusted project (--approve)" "$out" "FromProject from $NAME"
  out="$(run_in "$h/proj" "$h" -- --approve --print "/hello config")" || true
  expect "/hello config: project source" "$out" '  greeting: "FromProject" (project)'
  out="$(run_in "$h/proj" "$h" -- --no-approve --print "/hello")" || true
  expect "extensions.json: project file ignored when untrusted (--no-approve)" "$out" "FromUser from $NAME"
  out="$(run_in "$h/proj" "$h" -- --print "/hello")" || true
  expect "extensions.json: project file ignored without a trust decision" "$out" "FromUser from $NAME"

  h="$(newhome)"
  user="$h/$CONFIG_DIR/extensions.json"
  mkdir -p "$h/$CONFIG_DIR"
  echo '{"hello-world": {"greeting": 1}}' > "$user"
  out="$(run "$h" -- --print "/hello")" || true
  expect "extensions.json: invalid value warns with file and path, keeps the valid value" "$out" \
    "~$user: hello-world.greeting: must be string" "$GREETING from $NAME"

  printf '{\n  "hello-world": {"greeting": "x",}\n}\n' > "$user"
  out="$(run "$h" -- --print "/hello")" || true
  expect "extensions.json: invalid JSON warns with file and position, layer ignored" "$out" \
    "~$user: invalid JSON at line 2, column 35" "$GREETING from $NAME"

  echo '{"no-such-extension": {"a": 1}}' > "$user"
  out="$(run "$h" -- --print "/hello")" || true
  expect "extensions.json: unknown key warns only" "$out" "~$user: unknown key \"no-such-extension\"" \
    "$GREETING from $NAME"

  h="$(newhome)"
  run "$h" -- --print "/hello" > /dev/null || true
  if cmp -s "$DIST/$NAME/extensions.schema.json" "$h/$CONFIG_DIR/extensions.schema.json"; then
    pass "extensions.schema.json copied into the config dir"
  else
    fail "extensions.schema.json copied into the config dir"
  fi

  h="$(newhome)"
  mkdir -p "$h/$CONFIG_DIR"
  out="$(rpc "$BIN" "$h" live)" || true
  while IFS= read -r line; do
    case "$line" in
      PASS*) printf '%s\n' "$line" ;;
      *) fail "${line#FAIL }" ;;
    esac
  done <<< "$out"
}

verify_schema() {
  local schema="$DIST/$NAME/extensions.schema.json" out
  [[ -f "$schema" ]] || {
    fail "extensions.schema.json in the output"
    return
  }
  out="$(
    node --input-type=module - "$schema" "$ROOT/packages/config/package.json" <<- 'NODE'
		import { readFileSync } from "node:fs";
		import { createRequire } from "node:module";
		import { pathToFileURL } from "node:url";
		const [schemaFile, configPackage] = process.argv.slice(2);
		const { Value } = await import(pathToFileURL(createRequire(configPackage).resolve("typebox/value")).href);
		const schema = JSON.parse(readFileSync(schemaFile, "utf8"));
		console.log(Object.keys(schema.properties).filter((key) => key !== "$schema").sort().join(" "));
		console.log(Value.Check(schema, { $schema: "./extensions.schema.json", "hello-world": { greeting: "Ahoy" }, other: {} }));
		console.log(Value.Check(schema, { "hello-world": { greeting: 1 } }));
	NODE
  )"
  if [[ "$(sed -n 1p <<< "$out")" == "$SHIPPED" ]]; then
    pass "extensions.schema.json lists exactly the shipped extensions ($SHIPPED)"
  else
    fail "extensions.schema.json lists exactly the shipped extensions" "expected: $SHIPPED
got: $(sed -n 1p <<< "$out")"
  fi
  if [[ "$HELLO" == yes ]]; then
    if [[ "$(sed -n 2,3p <<< "$out" | tr '\n' ' ')" == "true false " ]]; then
      pass "extensions.schema.json accepts a valid file and rejects greeting: 1"
    else
      fail "extensions.schema.json accepts a valid file and rejects greeting: 1" "$out"
    fi
  fi
}

verify_bundled_settings() {
  # A hard-linked copy of the output whose defaults/settings.json (a new file) sets the thinking level.
  local copy="$TMP/bundled-$NAME" h level
  cp -al "$DIST/$NAME" "$copy"
  rm "$copy/defaults/settings.json"
  echo '{"defaultThinkingLevel": "low"}' > "$copy/defaults/settings.json"
  h="$(newhome)"
  level="$(rpc "$copy/$NAME" "$h" state)" || true
  if [[ "$level" == low ]]; then pass "bundled settings.json is a settings layer"; else fail "bundled settings.json is a settings layer" "$level"; fi
  mkdir -p "$h/$CONFIG_DIR"
  echo '{"defaultThinkingLevel": "high"}' > "$h/$CONFIG_DIR/settings.json"
  level="$(rpc "$copy/$NAME" "$h" state)" || true
  if [[ "$level" == high ]]; then pass "user settings.json overrides the bundled one"; else fail "user settings.json overrides the bundled one" "$level"; fi
  rm -rf "$copy"
}

verify_agent() {
  NAME="$1"
  CONFIG_DIR="$(field 'a.configDir' "$NAME")"
  XDG_NAME="$(field 'a.xdgName' "$NAME")"
  AGENT_DIR_VAR="$(field 'a.envAgentDir' "$NAME")"
  RUNTIME="$(field 'a.runtime' "$NAME")"
  SHIPPED="$(field 'a.extensions.flatMap((x) => x.configName ? [x.configName] : []).sort().join(" ")' "$NAME")"
  HELLO="$(field 'a.extensions.some((x) => x.configName === "hello-world") ? "yes" : "no"' "$NAME")"
  GREETING="$(field 'a.extensionSettings["hello-world"]?.greeting' "$NAME")"
  GREETING_SOURCE="$(field '"greeting" in (a.extensionOverrides["hello-world"] ?? {}) ? "bundled" : "default"' "$NAME")"
  BIN="$DIST/$NAME/$NAME"
  printf '\n== %s (%s)\n' "$NAME" "$RUNTIME"
  [[ -x "$BIN" ]] || {
    fail "$BIN exists (run: vp run build -- --agent $NAME)"
    return
  }

  local out h
  out="$(env -i HOME="$TMP" PATH=/usr/bin:/bin BUN_STATIC_HEAP_VERBOSE=1 "$BIN" --version 2>&1)" || true
  if [[ "$RUNTIME" == pi-bolt ]]; then
    if grep -q "image registered: true" <<< "$out"; then pass "image registered"; else fail "image registered" "$out"; fi
  elif grep -q "image registered: true" <<< "$out"; then
    fail "stock Bun build (no AOT image)" "$out"
  else
    pass "stock Bun build (no AOT image)"
  fi
  if out="$(env -i HOME="$TMP" PATH=/usr/bin:/bin "$BIN" --version 2>&1)"; then
    pass "--version runs ($(tail -1 <<< "$out"))"
  else
    fail "--version runs" "$out"
  fi
  out="$(env -i HOME="$TMP" PATH=/usr/bin:/bin "$BIN" --help 2> /dev/null)" || true
  if grep -q "^$NAME - " <<< "$out"; then pass "--help names $NAME"; else fail "--help names $NAME" "$(head -3 <<< "$out")"; fi
  out="$(node -p 'const p = require(process.argv[1]); [p.piConfig.name, p.piConfig.configDir, Object.keys(p.bin)].join(" ")' "$DIST/$NAME/package.json")"
  if [[ "$out" == "$NAME $CONFIG_DIR $NAME" ]]; then pass "output package.json branded ($out)"; else fail "output package.json branded" "$out"; fi

  verify_bundled_settings
  verify_schema

  if [[ "$HELLO" != yes ]]; then
    skip "XDG matrix, /hello, permissions, extensions.json and live reload need hello-world, which $NAME does not ship"
    return
  fi

  h="$(newhome)"
  check_case "no XDG" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR/cache" "$h"
  # Permissions: the config directory holds auth.json
  if [[ "$(mode "$h/$CONFIG_DIR")" == 700 ]]; then pass "config dir mode 0700"; else fail "config dir mode 0700" "$(mode "$h/$CONFIG_DIR")"; fi
  if [[ -f "$h/$CONFIG_DIR/auth.json" && "$(mode "$h/$CONFIG_DIR/auth.json")" == 600 ]]; then
    pass "auth.json mode 0600"
  else
    fail "auth.json mode 0600" "$(ls -l "$h/$CONFIG_DIR/auth.json" 2>&1)"
  fi

  h="$(newhome)"
  check_case "all XDG set" "$h/xc/$XDG_NAME" "$h/xd/$XDG_NAME" "$h/xs/$XDG_NAME" "$h/xk/$XDG_NAME" "$h" \
    XDG_CONFIG_HOME="$h/xc" XDG_DATA_HOME="$h/xd" XDG_STATE_HOME="$h/xs" XDG_CACHE_HOME="$h/xk"
  if [[ ! -e "$h/$CONFIG_DIR" ]]; then pass "all XDG set: nothing in ~/$CONFIG_DIR"; else fail "all XDG set: nothing in ~/$CONFIG_DIR" "$(find "$h/$CONFIG_DIR")"; fi

  h="$(newhome)"
  check_case "only XDG_CONFIG_HOME" "$h/xc/$XDG_NAME" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR/cache" "$h" XDG_CONFIG_HOME="$h/xc"

  h="$(newhome)"
  check_case "relative XDG_CONFIG_HOME ignored" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR" "$h/$CONFIG_DIR/cache" "$h" XDG_CONFIG_HOME=foo

  h="$(newhome)"
  check_case "$AGENT_DIR_VAR overrides XDG" "$h/custom" "$h/custom" "$h/custom" "$h/custom/cache" "$h" \
    "$AGENT_DIR_VAR=$h/custom" XDG_CONFIG_HOME="$h/xc" XDG_DATA_HOME="$h/xd" XDG_STATE_HOME="$h/xs" XDG_CACHE_HOME="$h/xk"

  h="$(newhome)"
  out="$(run "$h" -- --print "/hello")" || true
  if grep -qx "$GREETING from $NAME" <<< "$out"; then pass "/hello replies \"$GREETING from $NAME\""; else fail "/hello replies \"$GREETING from $NAME\"" "$out"; fi

  verify_extensions_json
}

mapfile -t NAMES < <(field 'r.agents.map((x) => x.name)')
for agent in "${NAMES[@]}"; do verify_agent "$agent"; done
[[ "$FAILED" -eq 0 ]] && printf '\nall checks passed (%s)\n' "${NAMES[*]}"
exit "$FAILED"

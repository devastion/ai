#!/usr/bin/env bash
# Checks a built binary: the AOT image is registered, the brand name is used, the XDG directory matrix resolves and
# stays inside the expected roots, /hello works without credentials, and config files get private permissions.
# Every case runs in a clean environment (env -i) with its own temporary HOME, removed on exit.
# Usage: scripts/verify-bin.sh [dist-dir]     (default: apps/cli/dist)
set -euo pipefail

usage() { echo "usage: scripts/verify-bin.sh [dist-dir]" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
esac
[[ $# -le 1 ]] || { usage; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
DIST="$(cd "${1:-$ROOT/apps/cli/dist}" && pwd)"
NAME="$(node -p 'require(process.argv[1]).name' "$ROOT/brand.config.json")"
CONFIG_DIR="$(node -p 'require(process.argv[1]).configDir' "$ROOT/brand.config.json")"
XDG_NAME="${CONFIG_DIR#.}"
AGENT_DIR_VAR="$(printf '%s' "$NAME" | tr '[:lower:]' '[:upper:]')_CODING_AGENT_DIR"
BIN="$DIST/$NAME"
[[ -x "$BIN" ]] || { echo "error: $BIN not found (run: vp run @devastion/cli#build:bin)" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0
pass() { printf 'PASS %s\n' "$1"; }
fail() {
	printf 'FAIL %s\n' "$1"
	[[ -z "${2:-}" ]] || printf '%s\n' "$2" | sed 's/^/     /'
	FAILED=1
}
mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }

# run HOME [VAR=value...] -- ARGS...: the binary in a clean environment, from inside HOME. A dummy API key only satisfies
# print mode's "a model is available" check: /hello is an extension command and runs before any request.
run() {
	local home="$1"
	shift
	local vars=()
	while [[ "$1" != -- ]]; do vars+=("$1"); shift; done
	shift
	(cd "$home" && env -i HOME="$home" PATH=/usr/bin:/bin TERM=dumb ANTHROPIC_API_KEY=dummy-not-a-credential PI_OFFLINE=1 \
		"${vars[@]}" "$BIN" "$@" 2>&1)
}

newhome() { mktemp -d "$TMP/home.XXXXXX"; }

# Image and branding
out="$(env -i HOME="$TMP" PATH=/usr/bin:/bin BUN_STATIC_HEAP_VERBOSE=1 "$BIN" --version 2>&1)" || true
if grep -q "image registered: true" <<<"$out"; then pass "image registered"; else fail "image registered" "$out"; fi
if out="$(env -i HOME="$TMP" PATH=/usr/bin:/bin "$BIN" --version 2>&1)"; then
	pass "--version runs ($(tail -1 <<<"$out"))"
else
	fail "--version runs" "$out"
fi
out="$(env -i HOME="$TMP" PATH=/usr/bin:/bin "$BIN" --help 2>/dev/null)" || true
if [[ "$(head -1 <<<"$out")" == "$NAME - "* ]]; then pass "--help names $NAME"; else fail "--help names $NAME" "$(head -3 <<<"$out")"; fi

# check_case LABEL CONFIG DATA STATE CACHE HOME [VAR=value...]: /hello paths prints the four directories, the extension
# folder is <data>/extensions/hello-world, and every file the run wrote is under one of those directories.
check_case() {
	local label="$1" config="$2" data="$3" state="$4" cache="$5" home="$6"
	shift 6
	local out expected stray file
	out="$(run "$home" "$@" -- --print "/hello paths")" || { fail "$label: /hello paths exits 0" "$out"; return; }
	expected="config: $config
data: $data
state: $state
cache: $cache
extension: $data/extensions/hello-world"
	if [[ "$(grep -cxF -f <(printf '%s\n' "$expected") <<<"$out")" -eq 5 ]]; then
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
		fail "$label: no ~/$CONFIG_DIR/agent, no ~/.pi" "$(ls -d "$home/$CONFIG_DIR/agent" "$home/.pi" 2>/dev/null)"
	fi
}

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

# /hello
h="$(newhome)"
out="$(run "$h" -- --print "/hello")" || true
if grep -qx "Hello from $NAME" <<<"$out"; then pass "/hello replies"; else fail "/hello replies" "$out"; fi

exit "$FAILED"

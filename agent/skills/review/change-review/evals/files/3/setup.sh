#!/usr/bin/env bash
set -euo pipefail
git init -q
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m root
git branch -M main
cat > TASK.md <<'P'
Issue #12: Add a --verbose flag to greet.sh that prints "debug: greeting <name>" to stderr.
P
cat > greet.sh <<'P'
#!/usr/bin/env bash
set -euo pipefail
name=${1:-world}
echo "hello $name"
P
git add -A; git -c user.name=t -c user.email=t@t commit -qm base
git checkout -q -b feature
cat > greet.sh <<'P'
#!/usr/bin/env bash
set -euo pipefail
verbose=0
[ "${1:-}" = "--verbose" ] && { verbose=1; shift; }
name=${1:-world}
[ $verbose = 1 ] && echo "debug: greeting $name" >&2
echo "hello, $name!"
P
cat > config.yml <<'P'
retries: 5
timeout: 1
P
git add -A; git -c user.name=t -c user.email=t@t commit -qm "verbose flag"
echo "# notes" >> greet.sh

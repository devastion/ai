#!/usr/bin/env bash
set -euo pipefail
git init -q
cat > AGENTS.md <<'EOF'
# Agent notes
- Use python3.
EOF
cat > build.sh <<'EOF'
#!/usr/bin/env bash
echo "building"
EOF
git add -A
git -c user.name=t -c user.email=t@t commit -qm init
cat > SESSION.md <<'EOF'
Session log: build.sh failed twice because it was run from a subdirectory; it must be run from repo root.
Also learned: never edit generated/ by hand, it is overwritten by the build.
EOF

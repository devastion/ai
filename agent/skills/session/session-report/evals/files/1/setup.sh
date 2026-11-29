#!/usr/bin/env bash
set -euo pipefail
git init -q
mkdir -p src tests
cat > src/slug.py <<'EOF'
def slugify(s):
    return s.lower().replace(" ", "-")
EOF
cat > tests/test_slug.py <<'EOF'
from src.slug import slugify

def test_basic():
    assert slugify("Hello World") == "hello-world"

def test_punctuation():
    assert slugify("Hi, There!") == "hi-there"
EOF
touch src/__init__.py
cat > TASK.md <<'EOF'
Task: slugify must lowercase, replace spaces with '-', and strip punctuation.
EOF
git add -A
git -c user.name=t -c user.email=t@t commit -qm init
cat >> src/slug.py <<'EOF'

# TODO strip punctuation
EOF
echo "scratch" > notes.tmp

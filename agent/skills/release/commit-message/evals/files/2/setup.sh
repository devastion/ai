#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
printf 'print("hi")\n' >app.py
printf '.venv\n' >.gitignore
git add . && c -m "Add app entry point"
printf 'print("hi there")\nprint("bye")\n' >app.py
printf 'API_TOKEN=fake-not-a-real-token-0000\n' >.env

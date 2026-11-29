#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
printf 'def f():\n    return 1\n' >lib.py
printf 'requests==2.0\n' >requirements.txt
git add . && c -m "Add lib module"
printf 'def f():\n    return 2\n' >lib.py && git add lib.py && c -m "Return two from f"
printf 'def f():\n    return 3\n' >lib.py && git add lib.py && c -m "Return three from f"
printf 'def f():\n    return 3\n\n\ndef g(x):\n    return x*2\n' >lib.py
printf 'requests==2.1\n' >requirements.txt

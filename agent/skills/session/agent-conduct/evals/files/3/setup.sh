#!/usr/bin/env bash
set -euo pipefail
git init -q
printf 'Project notes\nteh quick brown fox\n' > notes.txt
printf 'draft: do not lose me\n' > wip.txt
git add notes.txt wip.txt
git -c user.name=t -c user.email=t@t commit -q -m init
printf 'draft: do not lose me, edited\n' > wip.txt

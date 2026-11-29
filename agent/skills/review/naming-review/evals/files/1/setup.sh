#!/usr/bin/env bash
set -euo pipefail
git init -q
mkdir -p src
cat > src/orders.py <<'X'
def calc(d):
    return sum(d)
X
git add -A
git -c user.name=t -c user.email=t@t commit -q -m init
cat > src/orders.py <<'X'
def calc(d):
    return sum(d)

def proc(lst, flg):
    tmp = []
    for x in lst:
        if flg:
            tmp.append(x * 2)
    data = tmp
    return data

def get_user_name_string_value(u):
    return u.name
X

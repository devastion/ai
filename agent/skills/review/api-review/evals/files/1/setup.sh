#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
git add openapi.yaml && c -m "Add orders spec"
python3 - <<'EOF'
p = "openapi.yaml"
t = open(p).read()
t = t.replace("required: [id, total]", "required: [id, total, currency]")
t = t.replace("total: {type: number}", "total_amount: {type: number}\n        currency: {type: string}")
t = t.replace("enum: [open, paid]", "enum: [open, paid, refunded]")
t = t.replace("{name: status, in: query, schema: {type: string}}", "{name: status, in: query, required: true, schema: {type: string}}")
open(p, "w").write(t)
EOF

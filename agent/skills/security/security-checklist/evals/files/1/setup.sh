#!/usr/bin/env bash
set -euo pipefail
git init -q
mkdir -p app
cat > app/settings.py <<'EOF'
import os

DEBUG = False
DB_URL = os.environ["DB_URL"]
EOF
cat > .env.example <<'EOF'
DB_URL=postgres://user:pass@localhost/db
STRIPE_KEY=sk_live_FAKEFAKEFAKEFAKEFAKE0000
EOF
printf 'flask==3.0.0\n' > requirements.txt
git add .
git -c user.name=t -c user.email=t@t commit -q -m init

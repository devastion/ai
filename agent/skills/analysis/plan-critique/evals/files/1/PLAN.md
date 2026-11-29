# Plan: move sessions from Redis to Postgres

Goal: cut infra cost by dropping Redis.

1. Add a `sessions` table (id, data jsonb, expires_at).
2. Rewrite `session_store.py` to use Postgres.
3. Cut over in one deploy on Friday evening.
4. Delete the Redis cluster Monday.

Assumption: session reads are ~50/s, so Postgres will cope.

# accounts

The accounts service. It runs on PostgreSQL 16.

## Migrations

Migrations live in `migrations/` as numbered pairs, `NNNN_name.up.sql` and `NNNN_name.down.sql`, and run with
[golang-migrate](https://github.com/golang-migrate/migrate):

```bash
migrate -path migrations -database "$DATABASE_URL" up
migrate -path migrations -database "$DATABASE_URL" down 1
```

Each file runs in its own transaction unless it starts with a `-- no-transaction` comment line.
Every deploy runs the pending migrations before the new code starts; the old code keeps serving until then.

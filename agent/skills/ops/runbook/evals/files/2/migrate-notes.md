We need to drop the legacy_sessions table from the orders Postgres DB (host and db name are in the DATABASE_URL env var).
Nobody has a backup procedure documented. Pg version 15. Tool: psql.
Table is no longer read by any code since release 2024.3.

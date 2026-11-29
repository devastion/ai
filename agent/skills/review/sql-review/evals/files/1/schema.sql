CREATE TABLE users (id bigint primary key, email text not null, name text);
CREATE INDEX users_email_idx ON users (email);
CREATE TABLE orders (id bigint primary key, user_id bigint, total numeric);
CREATE TABLE events (id bigint primary key, created_at timestamptz, payload jsonb);
-- users ~ 20M rows, orders ~ 80M rows, events ~ 500M rows

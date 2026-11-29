-- synthetic example schema (PostgreSQL)
CREATE TABLE users (
  id BIGSERIAL PRIMARY KEY,
  fullname TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- ~80 million rows in production

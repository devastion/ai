BEGIN;
CREATE INDEX idx_orders_customer ON orders (customer_id);
ALTER TABLE orders ADD COLUMN archived boolean NOT NULL DEFAULT false;
ALTER TABLE orders ALTER COLUMN amount TYPE numeric(12,2);
ALTER TABLE orders DROP COLUMN legacy_ref;
UPDATE orders SET archived = true WHERE created_at < '2020-01-01';
COMMIT;

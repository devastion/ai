CREATE TABLE customers (id bigint primary key, name text);
CREATE INDEX customers_name_idx ON customers (name);
CREATE TABLE orders (id bigint primary key, customer_id bigint NULL); -- nullable FK
-- dev DB: 12 customers, 30 orders

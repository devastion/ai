-- customers with no orders
SELECT c.id, c.name
FROM customers c
WHERE c.id NOT IN (SELECT o.customer_id FROM orders o);

-- search
SELECT id FROM customers WHERE name LIKE '%son';

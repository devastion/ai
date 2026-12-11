# Changelog

## 3.1.0 - 2025-02-03

- `ttl: 0` now keeps entries until they are deleted. Before 3.1.0 it expired them at once.

## 3.0.0 - 2024-09-12

- Breaking: the default `ttl` is now 300 seconds (was 60).

## 2.4.0 - 2023-05-20

- Add `cache.delete(key)`.

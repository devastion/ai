Task: make reports service handle 3x traffic.
I scaled replicas to 6 and assumed the DB can take it, that /health checks the DB, and that CACHE_TTL is seconds.

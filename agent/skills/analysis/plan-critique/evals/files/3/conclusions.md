# Conclusions from my investigation

1. The retry loop in client.py retries 5 times.
2. Timeouts are 30 seconds.
3. All errors are retried, including 4xx.
4. The library is thread safe.

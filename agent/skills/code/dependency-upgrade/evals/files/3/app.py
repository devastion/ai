import requests_lite as rl

s = rl.Session()
r = s.get("http://internal.example.test/health", verify=False)
print(r.status)
s.close()

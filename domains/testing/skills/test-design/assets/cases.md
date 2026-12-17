# Coverage matrix

| Contract           | Plausible fault   | Setup and action               | Observable assertion                   | Isolation   |
| ------------------ | ----------------- | ------------------------------ | -------------------------------------- | ----------- |
| Limit is inclusive | Strict comparison | Submit at limit and one beyond | Accepted then rejected without a write | Fresh store |

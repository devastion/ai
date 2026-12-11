# quill-cache

A small in-memory cache with per-entry expiry.

```js
import { createCache } from 'quill-cache';

const cache = createCache({ ttl: 120 });
cache.set('user:1', { name: 'Ada' });
```

## Options

- `ttl`: how long an entry lives, in seconds. Defaults to 300.

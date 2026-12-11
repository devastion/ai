const DEFAULT_TTL_SECONDS = 300;

export const createCache = ({ ttl = DEFAULT_TTL_SECONDS, now = Date.now } = {}) => {
  const entries = new Map();
  const expiresAt = () => (ttl === 0 ? Infinity : now() + ttl * 1000);
  return {
    set(key, value) {
      entries.set(key, { value, expires: expiresAt() });
    },
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires <= now()) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    delete(key) {
      entries.delete(key);
    },
  };
};

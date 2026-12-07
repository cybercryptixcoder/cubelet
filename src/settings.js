// Settings, history and times, kept in the browser's localStorage under one prefix.
const PREFIX = 'cubelet:v1:';

export const store = {
  // An object setting merged over its defaults, so new settings get their default values.
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (raw == null) return fallback;
      return { ...(typeof fallback === 'object' && !Array.isArray(fallback) ? fallback : {}), ...JSON.parse(raw) };
    } catch {
      return fallback;
    }
  },
  getList(key) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Storage full or blocked (private mode): the app keeps working, it just won't remember.
    }
  },
};

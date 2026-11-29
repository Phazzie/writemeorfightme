// Test helper: a Storage-like object (getItem / setItem / removeItem / clear / key / length).
// createFakeStorage({ 'wmofm.keys': '...' }) starts with those items. dump() returns a plain copy.
export function createFakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    getItem(k) {
      k = String(k);
      return m.has(k) ? m.get(k) : null;
    },
    setItem(k, v) {
      m.set(String(k), String(v));
    },
    removeItem(k) {
      m.delete(String(k));
    },
    clear() {
      m.clear();
    },
    key(i) {
      return [...m.keys()][i] ?? null;
    },
    get length() {
      return m.size;
    },
    dump() {
      return Object.fromEntries(m);
    },
  };
}

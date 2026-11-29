// Test helper: a small in-memory IndexedDB.
// createFakeIndexedDB(options) -> an object shaped like window.indexedDB.
//   options.failOpen: true  -> every open() request fires `error` (like a browser that refuses site data)
//   options.throwOnOpen: true -> open() throws synchronously (like some private modes)
// Test controls on the returned factory:
//   setPutFailure(error | null, { sync } = {}): while set, every put/add request fails with that error
//     and its transaction aborts (like a full disk: QuotaExceededError), reported later through the
//     request's error event and the transaction's abort event. With { sync: true } put/add instead
//     throw the error synchronously from the put()/add() call itself (like DataCloneError), and no
//     request is made.
//   inspect(name): plain description of a database (version, stores, keyPaths, indexes, records).
// Data lives in the factory, so it survives db.close() and a new open() of the same factory.

const later = (fn) => setImmediate(fn);

function domError(name, message) {
  return new DOMException(message, name);
}

export function quotaError(message = 'Disk is full') {
  return new DOMException(message, 'QuotaExceededError');
}

function makeEvent(type, target, extra = {}) {
  return {
    type,
    target,
    currentTarget: target,
    defaultPrevented: false,
    _stopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this._stopped = true;
    },
    stopImmediatePropagation() {
      this._stopped = true;
    },
    ...extra,
  };
}

class FakeEventTarget {
  constructor() {
    this._listeners = {};
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  removeEventListener(type, fn) {
    const l = this._listeners[type];
    if (l) this._listeners[type] = l.filter((f) => f !== fn);
  }
  _dispatch(type, evt) {
    evt.currentTarget = this;
    const h = this['on' + type];
    if (typeof h === 'function') h.call(this, evt);
    for (const fn of [...(this._listeners[type] || [])]) {
      if (typeof fn === 'function') fn.call(this, evt);
      else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(evt);
    }
  }
}

function stringList(names) {
  const arr = [...names].sort();
  return Object.assign(arr, {
    contains(n) {
      return arr.includes(n);
    },
    item(i) {
      return arr[i] ?? null;
    },
  });
}

function typeRank(k) {
  if (typeof k === 'number') return 1;
  if (k instanceof Date) return 2;
  if (typeof k === 'string') return 3;
  if (Array.isArray(k)) return 5;
  return 4;
}

function cmp(a, b) {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (Array.isArray(a)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const c = cmp(a[i], b[i]);
      if (c) return c;
    }
    return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
  }
  const va = a instanceof Date ? a.getTime() : a;
  const vb = b instanceof Date ? b.getTime() : b;
  return va < vb ? -1 : va > vb ? 1 : 0;
}

function validKey(k) {
  return typeof k === 'string' || (typeof k === 'number' && !Number.isNaN(k)) || k instanceof Date || (Array.isArray(k) && k.every(validKey));
}

function extractKey(value, keyPath) {
  if (keyPath == null) return undefined;
  if (Array.isArray(keyPath)) return keyPath.map((p) => extractKey(value, p));
  let v = value;
  for (const part of String(keyPath).split('.').filter(Boolean)) {
    if (v == null || typeof v !== 'object') return undefined;
    v = v[part];
  }
  return v;
}

function matches(query, key) {
  if (query === undefined || query === null) return true;
  if (typeof query === 'object' && typeof query.includes === 'function' && !Array.isArray(query)) return query.includes(key);
  return cmp(query, key) === 0;
}

// Minimal IDBKeyRange stand-in, available as factory.IDBKeyRange.
export const FakeKeyRange = {
  only(v) {
    return { lower: v, upper: v, lowerOpen: false, upperOpen: false, includes: (k) => cmp(k, v) === 0 };
  },
  bound(lower, upper, lowerOpen = false, upperOpen = false) {
    return {
      lower,
      upper,
      lowerOpen,
      upperOpen,
      includes: (k) => {
        const a = cmp(k, lower);
        const b = cmp(k, upper);
        return (lowerOpen ? a > 0 : a >= 0) && (upperOpen ? b < 0 : b <= 0);
      },
    };
  },
  lowerBound(lower, open = false) {
    return { lower, lowerOpen: open, includes: (k) => (open ? cmp(k, lower) > 0 : cmp(k, lower) >= 0) };
  },
  upperBound(upper, open = false) {
    return { upper, upperOpen: open, includes: (k) => (open ? cmp(k, upper) < 0 : cmp(k, upper) <= 0) };
  },
};

class StoreData {
  constructor(name, keyPath, autoIncrement) {
    this.name = name;
    this.keyPath = keyPath ?? null;
    this.autoIncrement = !!autoIncrement;
    this.nextKey = 1;
    this.records = new Map(); // serialized key -> { key, value }
    this.indexes = new Map(); // name -> { keyPath, unique, multiEntry }
  }
  sorted() {
    return [...this.records.values()].sort((x, y) => cmp(x.key, y.key));
  }
}

const keyId = (k) => JSON.stringify([typeRank(k), k instanceof Date ? k.getTime() : k]);

class FakeRequest extends FakeEventTarget {
  constructor(source, transaction) {
    super();
    this.source = source;
    this.transaction = transaction;
    this.readyState = 'pending';
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
  }
}

class FakeOpenRequest extends FakeRequest {
  constructor() {
    super(null, null);
    this.onupgradeneeded = null;
    this.onblocked = null;
  }
}

class FakeTransaction extends FakeEventTarget {
  constructor(db, names, mode) {
    super();
    this.db = db;
    this.mode = mode;
    this.objectStoreNames = stringList(names);
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this.durability = 'default';
    this._pending = 0;
    this._finished = false;
    this._aborted = false;
    this._undo = [];
    this._checkScheduled = false;
    this._maybeFinish();
  }
  objectStore(name) {
    if (this._finished) throw domError('InvalidStateError', 'The transaction has finished.');
    if (!this.objectStoreNames.contains(name)) throw domError('NotFoundError', `No object store named ${name} in this transaction.`);
    const data = this.db._data.stores.get(name);
    if (!data) throw domError('NotFoundError', `No object store named ${name}.`);
    return new FakeObjectStore(this, data);
  }
  abort() {
    if (this._finished) throw domError('InvalidStateError', 'The transaction has finished.');
    this._abort(domError('AbortError', 'The transaction was aborted.'), true);
  }
  commit() {
    // Finishes as soon as pending requests are done (the normal path does this anyway).
  }
  _abort(error, byCall = false) {
    if (this._finished) return;
    this._finished = true;
    this._aborted = true;
    this.error = byCall ? null : error;
    for (let i = this._undo.length - 1; i >= 0; i--) this._undo[i]();
    this._undo = [];
    later(() => {
      this._dispatch('abort', makeEvent('abort', this));
      this.db._dispatch('abort', makeEvent('abort', this));
    });
  }
  _request(source, op) {
    if (this._finished) throw domError('TransactionInactiveError', 'The transaction has finished.');
    const req = new FakeRequest(source, this);
    this._pending++;
    later(() => this._run(req, op));
    return req;
  }
  _run(req, op) {
    if (this._aborted) {
      this._pending--;
      req.readyState = 'done';
      req.error = domError('AbortError', 'The transaction was aborted.');
      req._dispatch('error', makeEvent('error', req));
      return;
    }
    let ok = true;
    let result;
    try {
      result = op();
    } catch (e) {
      ok = false;
      req.readyState = 'done';
      req.error = e;
      const evt = makeEvent('error', req);
      req._dispatch('error', evt);
      if (!evt._stopped) this._dispatch('error', evt);
      if (!evt._stopped) this.db._dispatch('error', evt);
      this._pending--;
      if (!evt.defaultPrevented || (e && e.name === 'QuotaExceededError')) this._abort(e);
      else this._maybeFinish();
    }
    if (ok) {
      req.readyState = 'done';
      req.result = result;
      req._dispatch('success', makeEvent('success', req));
      this._pending--;
      this._maybeFinish();
    }
  }
  _maybeFinish() {
    if (this._finished || this._pending > 0 || this._checkScheduled) return;
    this._checkScheduled = true;
    later(() => {
      this._checkScheduled = false;
      if (this._finished || this._pending > 0) return;
      this._finished = true;
      this._undo = [];
      this._dispatch('complete', makeEvent('complete', this));
    });
  }
  _write(storeData, key) {
    const id = keyId(key);
    const had = storeData.records.has(id);
    const prev = storeData.records.get(id);
    this._undo.push(() => {
      if (had) storeData.records.set(id, prev);
      else storeData.records.delete(id);
    });
  }
}

class FakeCursor {
  constructor(source, tx, request, entries, valueCursor) {
    this.source = source;
    this.request = request;
    this._tx = tx;
    this._entries = entries; // [{ key, primaryKey, storeData }]
    this._i = -1;
    this._valueCursor = valueCursor;
    this.direction = 'next';
  }
  get key() {
    return this._entries[this._i]?.key;
  }
  get primaryKey() {
    return this._entries[this._i]?.primaryKey;
  }
  get value() {
    if (!this._valueCursor) return undefined;
    const e = this._entries[this._i];
    if (!e) return undefined;
    const rec = e.storeData.records.get(keyId(e.primaryKey));
    return rec ? structuredClone(rec.value) : undefined;
  }
  _step(n) {
    const tx = this._tx;
    if (tx._finished) throw domError('TransactionInactiveError', 'The transaction has finished.');
    const req = this.request;
    req.readyState = 'pending';
    tx._pending++;
    later(() => {
      this._i += n;
      while (this._i < this._entries.length) {
        const e = this._entries[this._i];
        if (e.storeData.records.has(keyId(e.primaryKey))) break;
        this._i++;
      }
      tx._run(req, () => (this._i < this._entries.length ? this : null));
    });
  }
  continue() {
    this._step(1);
  }
  advance(n) {
    this._step(n);
  }
  update(value) {
    const e = this._entries[this._i];
    return new FakeObjectStore(this._tx, e.storeData).put(value);
  }
  delete() {
    const e = this._entries[this._i];
    return new FakeObjectStore(this._tx, e.storeData).delete(e.primaryKey);
  }
}

function openCursorOn(source, tx, entries, valueCursor) {
  if (tx._finished) throw domError('TransactionInactiveError', 'The transaction has finished.');
  const req = new FakeRequest(source, tx);
  const cursor = new FakeCursor(source, tx, req, entries, valueCursor);
  cursor._i = -1;
  tx._pending++;
  later(() => {
    cursor._i = 0;
    tx._run(req, () => (cursor._i < entries.length ? cursor : null));
  });
  return req;
}

class FakeIndex {
  constructor(store, name) {
    this.objectStore = store;
    this.name = name;
    const def = store._data.indexes.get(name);
    this.keyPath = def.keyPath;
    this.unique = def.unique;
    this.multiEntry = def.multiEntry;
  }
  _entries(query) {
    const out = [];
    for (const rec of this.objectStore._data.sorted()) {
      const k = extractKey(rec.value, this.keyPath);
      const keys = this.multiEntry && Array.isArray(k) ? k : [k];
      for (const one of keys) if (one !== undefined && validKey(one) && matches(query, one)) out.push({ key: one, primaryKey: rec.key, value: rec.value, storeData: this.objectStore._data });
    }
    return out.sort((a, b) => cmp(a.key, b.key) || cmp(a.primaryKey, b.primaryKey));
  }
  get(query) {
    return this.objectStore._tx._request(this, () => {
      const e = this._entries(query)[0];
      return e ? structuredClone(e.value) : undefined;
    });
  }
  getKey(query) {
    return this.objectStore._tx._request(this, () => this._entries(query)[0]?.primaryKey);
  }
  getAll(query, count) {
    return this.objectStore._tx._request(this, () => {
      const list = this._entries(query).map((e) => structuredClone(e.value));
      return count ? list.slice(0, count) : list;
    });
  }
  getAllKeys(query, count) {
    return this.objectStore._tx._request(this, () => {
      const list = this._entries(query).map((e) => e.primaryKey);
      return count ? list.slice(0, count) : list;
    });
  }
  count(query) {
    return this.objectStore._tx._request(this, () => this._entries(query).length);
  }
  openCursor(query) {
    return openCursorOn(this, this.objectStore._tx, this._entries(query), true);
  }
  openKeyCursor(query) {
    return openCursorOn(this, this.objectStore._tx, this._entries(query), false);
  }
}

class FakeObjectStore {
  constructor(tx, data) {
    this.transaction = tx;
    this._tx = tx;
    this._data = data;
    this.name = data.name;
    this.keyPath = data.keyPath;
    this.autoIncrement = data.autoIncrement;
  }
  get indexNames() {
    return stringList(this._data.indexes.keys());
  }
  _checkWrite() {
    if (this._tx._finished) throw domError('TransactionInactiveError', 'The transaction has finished.');
    if (this._tx.mode === 'readonly') throw domError('ReadOnlyError', 'The transaction is read-only.');
  }
  _entries(query) {
    return this._data
      .sorted()
      .filter((r) => matches(query, r.key))
      .map((r) => ({ key: r.key, primaryKey: r.key, value: r.value, storeData: this._data }));
  }
  _store(value, key, noOverwrite) {
    this._checkWrite();
    if (this._tx.db._factory._putFailure && this._tx.db._factory._putFailSync) throw this._tx.db._factory._putFailure;
    const clone = structuredClone(value);
    let k = this._data.keyPath != null ? extractKey(clone, this._data.keyPath) : key;
    if (k === undefined && this._data.autoIncrement) k = this._data.nextKey;
    if (!validKey(k)) throw domError('DataError', 'The object store uses in-line keys and the key path did not yield a valid key.');
    const factory = this._tx.db._factory;
    return this._tx._request(this, () => {
      if (factory._putFailure) throw factory._putFailure;
      if (noOverwrite && this._data.records.has(keyId(k))) throw domError('ConstraintError', 'Key already exists in the object store.');
      for (const [name, def] of this._data.indexes) {
        if (!def.unique) continue;
        const ik = extractKey(clone, def.keyPath);
        for (const rec of this._data.records.values()) {
          if (cmp(rec.key, k) !== 0 && ik !== undefined && cmp(extractKey(rec.value, def.keyPath), ik) === 0) throw domError('ConstraintError', `Unique index ${name} violated.`);
        }
      }
      this._tx._write(this._data, k);
      this._data.records.set(keyId(k), { key: k, value: clone });
      if (typeof k === 'number' && k >= this._data.nextKey) this._data.nextKey = Math.floor(k) + 1;
      return k;
    });
  }
  put(value, key) {
    return this._store(value, key, false);
  }
  add(value, key) {
    return this._store(value, key, true);
  }
  get(query) {
    if (this._tx._finished) throw domError('TransactionInactiveError', 'The transaction has finished.');
    return this._tx._request(this, () => {
      const e = this._entries(query)[0];
      return e ? structuredClone(e.value) : undefined;
    });
  }
  getKey(query) {
    return this._tx._request(this, () => this._entries(query)[0]?.key);
  }
  getAll(query, count) {
    if (this._tx._finished) throw domError('TransactionInactiveError', 'The transaction has finished.');
    return this._tx._request(this, () => {
      const list = this._entries(query).map((e) => structuredClone(e.value));
      return count ? list.slice(0, count) : list;
    });
  }
  getAllKeys(query, count) {
    return this._tx._request(this, () => {
      const list = this._entries(query).map((e) => e.key);
      return count ? list.slice(0, count) : list;
    });
  }
  count(query) {
    return this._tx._request(this, () => this._entries(query).length);
  }
  delete(query) {
    this._checkWrite();
    return this._tx._request(this, () => {
      for (const e of this._entries(query)) {
        this._tx._write(this._data, e.key);
        this._data.records.delete(keyId(e.key));
      }
      return undefined;
    });
  }
  clear() {
    this._checkWrite();
    return this._tx._request(this, () => {
      for (const e of this._entries(undefined)) {
        this._tx._write(this._data, e.key);
        this._data.records.delete(keyId(e.key));
      }
      return undefined;
    });
  }
  openCursor(query) {
    return openCursorOn(this, this._tx, this._entries(query), true);
  }
  openKeyCursor(query) {
    return openCursorOn(this, this._tx, this._entries(query), false);
  }
  index(name) {
    if (!this._data.indexes.has(name)) throw domError('NotFoundError', `No index named ${name}.`);
    return new FakeIndex(this, name);
  }
  createIndex(name, keyPath, opts = {}) {
    if (this._tx.mode !== 'versionchange') throw domError('InvalidStateError', 'Indexes can only be created during an upgrade.');
    if (this._data.indexes.has(name)) throw domError('ConstraintError', `Index ${name} already exists.`);
    this._data.indexes.set(name, { keyPath, unique: !!opts.unique, multiEntry: !!opts.multiEntry });
    this._tx._undo.push(() => this._data.indexes.delete(name));
    return new FakeIndex(this, name);
  }
  deleteIndex(name) {
    if (this._tx.mode !== 'versionchange') throw domError('InvalidStateError', 'Indexes can only be deleted during an upgrade.');
    this._data.indexes.delete(name);
  }
}

class FakeDatabase extends FakeEventTarget {
  constructor(factory, data, version) {
    super();
    this._factory = factory;
    this._data = data;
    this.name = data.name;
    this.version = version;
    this._closed = false;
    this._upgradeTx = null;
    this.onversionchange = null;
    this.onclose = null;
    this.onerror = null;
    this.onabort = null;
  }
  get objectStoreNames() {
    return stringList(this._data.stores.keys());
  }
  createObjectStore(name, opts = {}) {
    if (!this._upgradeTx || this._upgradeTx._finished) throw domError('InvalidStateError', 'Object stores can only be created during an upgrade.');
    if (this._data.stores.has(name)) throw domError('ConstraintError', `Object store ${name} already exists.`);
    const sd = new StoreData(name, opts.keyPath, opts.autoIncrement);
    this._data.stores.set(name, sd);
    this._upgradeTx.objectStoreNames = stringList(this._data.stores.keys());
    this._upgradeTx._undo.push(() => this._data.stores.delete(name));
    return new FakeObjectStore(this._upgradeTx, sd);
  }
  deleteObjectStore(name) {
    if (!this._upgradeTx || this._upgradeTx._finished) throw domError('InvalidStateError', 'Object stores can only be deleted during an upgrade.');
    this._data.stores.delete(name);
  }
  transaction(names, mode = 'readonly', options = {}) {
    if (this._closed) throw domError('InvalidStateError', 'The database connection is closing.');
    if (this._upgradeTx && !this._upgradeTx._finished) throw domError('InvalidStateError', 'An upgrade is running.');
    const list = typeof names === 'string' ? [names] : [...names];
    if (list.length === 0) throw domError('InvalidAccessError', 'No object store names given.');
    for (const n of list) if (!this._data.stores.has(n)) throw domError('NotFoundError', `No object store named ${n}.`);
    if (mode !== 'readonly' && mode !== 'readwrite') throw new TypeError(`Bad transaction mode ${mode}`);
    const tx = new FakeTransaction(this, list, mode);
    if (options && options.durability) tx.durability = options.durability;
    return tx;
  }
  close() {
    this._closed = true;
    this._factory._connections.delete(this);
  }
}

class DbData {
  constructor(name) {
    this.name = name;
    this.version = 0;
    this.stores = new Map();
  }
}

export function createFakeIndexedDB({ failOpen = false, throwOnOpen = false } = {}) {
  const dbs = new Map();
  const factory = {
    _putFailure: null,
    _putFailSync: false,
    _connections: new Set(),
    openCalls: [],
    IDBKeyRange: FakeKeyRange,
    setPutFailure(err, { sync = false } = {}) {
      factory._putFailure = err || null;
      factory._putFailSync = !!(err && sync);
    },
    cmp,
    databases() {
      return Promise.resolve([...dbs.values()].map((d) => ({ name: d.name, version: d.version })));
    },
    deleteDatabase(name) {
      const req = new FakeOpenRequest();
      later(() => {
        dbs.delete(name);
        req.readyState = 'done';
        req._dispatch('success', makeEvent('success', req, { oldVersion: 0, newVersion: null }));
      });
      return req;
    },
    open(name, version) {
      factory.openCalls.push({ name, version });
      if (throwOnOpen) throw domError('SecurityError', 'The operation is insecure.');
      if (version !== undefined && (!Number.isInteger(version) || version < 1)) throw new TypeError('Bad version');
      const req = new FakeOpenRequest();
      later(() => {
        if (failOpen) {
          req.readyState = 'done';
          req.error = domError('UnknownError', 'Internal error opening backing store for indexedDB.open.');
          req._dispatch('error', makeEvent('error', req));
          return;
        }
        let data = dbs.get(name);
        const created = !data;
        if (!data) {
          data = new DbData(name);
          dbs.set(name, data);
        }
        const wanted = version ?? (data.version || 1);
        if (wanted < data.version) {
          req.readyState = 'done';
          req.error = domError('VersionError', 'The requested version is less than the existing version.');
          req._dispatch('error', makeEvent('error', req));
          return;
        }
        const conn = new FakeDatabase(factory, data, wanted);
        factory._connections.add(conn);
        if (wanted > data.version) {
          const oldVersion = data.version;
          data.version = wanted;
          const tx = new FakeTransaction(conn, [...data.stores.keys()], 'versionchange');
          conn._upgradeTx = tx;
          req.transaction = tx;
          req.readyState = 'done';
          req.result = conn;
          tx.addEventListener('complete', () => {
            req.transaction = null;
            conn._upgradeTx = null;
            req._dispatch('success', makeEvent('success', req));
          });
          tx.addEventListener('abort', () => {
            data.version = oldVersion;
            if (created) dbs.delete(name);
            req.transaction = null;
            req.result = undefined;
            req.error = domError('AbortError', 'The upgrade was aborted.');
            conn._closed = true;
            req._dispatch('error', makeEvent('error', req));
          });
          try {
            req._dispatch('upgradeneeded', makeEvent('upgradeneeded', req, { oldVersion, newVersion: wanted }));
          } catch (e) {
            tx._abort(e);
          }
          return;
        }
        req.readyState = 'done';
        req.result = conn;
        req._dispatch('success', makeEvent('success', req));
      });
      return req;
    },
    inspect(name) {
      const d = dbs.get(name);
      if (!d) return null;
      const stores = {};
      for (const [sn, sd] of d.stores) {
        stores[sn] = {
          keyPath: sd.keyPath,
          indexes: Object.fromEntries([...sd.indexes].map(([n, def]) => [n, def.keyPath])),
          records: sd.sorted().map((r) => structuredClone(r.value)),
        };
      }
      return { name: d.name, version: d.version, stores };
    },
    names() {
      return [...dbs.keys()];
    },
  };
  return factory;
}

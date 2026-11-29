/* CrownIQ storage: cases and scans in IndexedDB (falls back to memory). */
'use strict';
(function () {
  const CIQ = window.CIQ;
  let dbp = null;
  const mem = { cases: new Map(), scans: new Map() };

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve) => {
      try {
        const req = indexedDB.open('crowniq', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('cases')) db.createObjectStore('cases', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('scans')) db.createObjectStore('scans');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    if (!db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then((r) => (result = r));
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  const Store = {
    async listCases() {
      const db = await open();
      if (!db) return [...mem.cases.values()].sort((a, b) => b.updated - a.updated);
      const all = await tx('cases', 'readonly', (s) => req2p(s.getAll()));
      return (all || []).sort((a, b) => b.updated - a.updated);
    },
    async getCase(id) {
      const db = await open();
      if (!db) return mem.cases.get(id) || null;
      return tx('cases', 'readonly', (s) => req2p(s.get(id)));
    },
    async putCase(c) {
      c.updated = Date.now();
      const db = await open();
      if (!db) { mem.cases.set(c.id, JSON.parse(JSON.stringify(c))); return; }
      return tx('cases', 'readwrite', (s) => { s.put(c); });
    },
    async deleteCase(id) {
      const db = await open();
      if (!db) { mem.cases.delete(id); mem.scans.delete(id + ':prep'); mem.scans.delete(id + ':antag'); return; }
      await tx('cases', 'readwrite', (s) => { s.delete(id); });
      await tx('scans', 'readwrite', (s) => { s.delete(id + ':prep'); s.delete(id + ':antag'); s.delete(id + ':sculpt'); });
    },
    async putBlob(key, value) {
      const db = await open();
      if (!db) { mem.scans.set(key, value); return; }
      return tx('scans', 'readwrite', (s) => { s.put(value, key); });
    },
    async getBlob(key) {
      const db = await open();
      if (!db) return mem.scans.get(key) || null;
      return tx('scans', 'readonly', (s) => req2p(s.get(key)));
    },
    async deleteBlob(key) {
      const db = await open();
      if (!db) { mem.scans.delete(key); return; }
      return tx('scans', 'readwrite', (s) => { s.delete(key); });
    },
  };

  CIQ.Store = Store;
})();

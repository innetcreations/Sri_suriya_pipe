'use strict';
/**
 * SQLite through Node's own built-in module (node:sqlite, Node 22.5+).
 *
 * Why this exists: better-sqlite3 is a native add-on. On many web hosts (cPanel "Setup Node.js App", shared hosting)
 * `npm install` cannot download or compile it. node:sqlite ships inside Node itself, so nothing has to be installed.
 * This small adapter gives it the same synchronous API the rest of the app already uses:
 *   prepare().get/all/run/iterate, exec, pragma, transaction, backup, close.
 */
const fs = require('fs');

function load() {
  // Node prints an "ExperimentalWarning" for this module; hide only that one line.
  const orig = process.emitWarning;
  process.emitWarning = function (w, ...rest) {
    const text = typeof w === 'string' ? w : (w && w.message) || '';
    if (/SQLite is an experimental feature/i.test(text)) return undefined;
    return orig.call(process, w, ...rest);
  };
  try { return require('node:sqlite'); } finally { process.emitWarning = orig; }
}

// Rows from node:sqlite have no prototype; give them a normal one so code can treat them like any object.
const plain = (r) => (r && Object.getPrototypeOf(r) === null ? Object.assign({}, r) : r);

function open(file) {
  const { DatabaseSync } = load();
  const d = new DatabaseSync(file);
  let depth = 0;

  const api = {
    prepare(sql) {
      const st = d.prepare(sql);
      return {
        get: (...a) => plain(st.get(...a)),
        all: (...a) => st.all(...a).map(plain),
        run: (...a) => { const r = st.run(...a); return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid }; },
        iterate: (...a) => (function* () { for (const r of st.all(...a)) yield plain(r); })(),
      };
    },
    exec: (sql) => { d.exec(sql); },
    // db.pragma('journal_mode = WAL'), db.pragma('wal_checkpoint(PASSIVE)'), db.pragma('x', { simple: true })
    pragma(p, opts) {
      const rows = d.prepare(`PRAGMA ${p}`).all().map(plain);
      if (opts && opts.simple) { const first = rows[0]; return first ? first[Object.keys(first)[0]] : undefined; }
      return rows;
    },
    // db.transaction(fn) returns a function; calling it runs fn inside BEGIN/COMMIT (nested calls use savepoints).
    transaction(fn) {
      return (...args) => {
        const outer = depth === 0; const sp = `ssp_sp_${depth}`;
        d.exec(outer ? 'BEGIN' : `SAVEPOINT ${sp}`); depth++;
        try {
          const out = fn(...args);
          depth--; d.exec(outer ? 'COMMIT' : `RELEASE ${sp}`);
          return out;
        } catch (e) {
          depth--;
          try { d.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch { /* already rolled back */ }
          throw e;
        }
      };
    },
    // A consistent copy of the whole database (VACUUM INTO refuses to overwrite, so remove an old file first).
    backup: async (dest) => { try { fs.unlinkSync(dest); } catch { /* not there */ } d.exec(`VACUUM INTO '${String(dest).replace(/'/g, "''")}'`); },
    close: () => d.close(),
  };
  return api;
}

function available() {
  try { load(); return true; } catch { return false; }
}

module.exports = { open, available };

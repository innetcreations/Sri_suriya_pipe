// Test fixture: pretend better-sqlite3 cannot be installed on this host (as on some cPanel plans)
const M = require('module'); const orig = M._load;
M._load = function (req, ...r) { if (req === 'better-sqlite3') { const e = new Error("Cannot find module 'better-sqlite3'"); e.code = 'MODULE_NOT_FOUND'; throw e; } return orig.call(this, req, ...r); };

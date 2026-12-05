'use strict';
/**
 * Start-up file for web hosts that ask for "app.js" - cPanel "Setup Node.js App" (Phusion Passenger), Hostinger, etc.
 * In the hosting panel set:  Application startup file = app.js
 *
 * It does exactly what `npm start` does. The only extra: if the site cannot start, the reason is written to
 * startup-error.log in this folder (open it in the File Manager) instead of leaving you with a blank error page.
 */
const fs = require('fs');
const path = require('path');

function reportFatal(e) {
  const msg = `${new Date().toISOString()}  ${e && e.stack ? e.stack : e}\n`;
  console.error('[fatal]', e);
  try { fs.appendFileSync(path.join(__dirname, 'startup-error.log'), msg); } catch { /* read-only folder */ }
}

try {
  require('./server').main().catch((e) => { reportFatal(e); process.exit(1); });
} catch (e) {   // e.g. a missing setting that makes src/config.js stop at once
  reportFatal(e); process.exit(1);
}

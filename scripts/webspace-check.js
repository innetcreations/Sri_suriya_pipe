'use strict';
/**
 * "Is this hosting ready?" - run on the server (SSH / cPanel Terminal) or on your PC:
 *     npm run webspace:check            checks Node, database, folders, .env
 *     npm run webspace:check -- --net   also tests outgoing internet access (EmailJS, Supabase, Google)
 * No terminal on your plan? Sign in and open Admin -> Health instead: it shows the same facts for the running site.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const wantNet = process.argv.includes('--net');

const env = {};
try { for (const l of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i); if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); } } catch { /* no .env */ }
for (const k of Object.keys(process.env)) if (!(k in env)) env[k] = process.env[k];

let bad = 0; let warn = 0;
const line = (tag, label, hint) => console.log(`  [${tag}] ${label}${hint ? `\n         -> ${hint}` : ''}`);
const ok = (c, label, hint) => { if (!c) bad++; line(c ? ' OK ' : 'TODO', label, c ? '' : hint); };
const note = (c, label, hint) => { if (!c) warn++; line(c ? ' OK ' : 'WARN', label, c ? '' : hint); };

(async () => {
  console.log('\n  Webspace Kit / cPanel readiness check\n');
  const [maj, min] = process.versions.node.split('.').map(Number);
  ok(maj >= 22, `Node.js ${process.version} (needs 22 or newer)`, 'cPanel -> Setup Node.js App -> choose the highest Node.js version offered. If 22+ is not offered, ask the host or use a VPS.');

  // database engine
  let engine = '';
  try { require('better-sqlite3')(':memory:').close(); engine = 'better-sqlite3'; } catch { /* try built-in */ }
  if (!engine) { try { if (require('../src/db-nodesqlite').available()) engine = 'node-sqlite (built into Node - no install needed)'; } catch { /* none */ } }
  ok(!!engine, `Database engine available: ${engine || 'none'}`, 'Use Node.js 22.13 or newer so the built-in SQLite exists, then press "Run NPM Install" again.');
  note(maj > 22 || (maj === 22 && min >= 13) || engine === 'better-sqlite3', 'Node.js has built-in SQLite as a safety net (22.13+)', 'Optional: choose a newer Node.js version in the panel.');

  ok(fs.existsSync(path.join(root, 'app.js')), 'app.js (the start-up file) is present', 'In Setup Node.js App set "Application startup file" to app.js.');
  ok(fs.existsSync(path.join(root, 'node_modules', 'express')), 'Packages are installed (node_modules/express)', 'Setup Node.js App -> Run NPM Install.');
  const inWeb = /[\\/](public_html|htdocs|httpdocs|wwwroot|www)([\\/]|$)/i.test(root);
  ok(!inWeb, 'The app folder is OUTSIDE public_html', 'Move the folder to your home directory (for example /home/USER/suriya-app) so data/ and .env cannot be downloaded.');

  ok(fs.existsSync(path.join(root, '.env')) || !!process.env.APP_SECRET, 'Settings found (.env file or panel variables)', 'Upload the .env from the package ZIP (File Manager -> Settings -> Show Hidden Files).');
  ok(env.NODE_ENV === 'production', 'NODE_ENV=production', 'Add NODE_ENV=production to .env (or set Application mode: Production).');
  ok(/^https:\/\/[^/]+\.[a-z]{2,}$/i.test(env.SITE_URL || '') && !/localhost/.test(env.SITE_URL || ''), `SITE_URL is your https address (${env.SITE_URL || 'not set'})`, 'Set SITE_URL=https://yourdomain.com in .env.');
  ok((env.APP_SECRET || '').length >= 32, 'APP_SECRET is set (32+ characters)', 'Run: npm run setup   or paste a long random text. Never change it later.');
  note(!!env.ADMIN_EMAIL || fs.existsSync(path.join(root, 'data', 'app.db')), 'ADMIN_EMAIL is set, or a database with an admin already exists', 'Add ADMIN_EMAIL and ADMIN_PASSWORD to .env before the first start.');
  note(!!env.ALLOWED_HOSTS, 'ALLOWED_HOSTS is set', 'Add ALLOWED_HOSTS=yourdomain.com,www.yourdomain.com');

  for (const d of [path.join(root, env.DATA_DIR || 'data'), path.join(root, env.UPLOAD_DIR || path.join('public', 'assets', 'uploads'))]) {
    let w = false; try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); w = true; } catch { /* no */ }
    ok(w, `Folder is writable: ${path.relative(root, d)}`, 'In File Manager give the folder permission 755 (or 775) and make sure it belongs to your account.');
  }
  const rssMb = Math.round(process.memoryUsage().rss / 1048576);
  line(' info', `This check uses ${rssMb} MB of memory. The running site normally needs 80-150 MB; shared plans usually allow 512 MB-1 GB.`);

  if (wantNet) {
    console.log('\n  Outgoing internet access (needed for EmailJS, Supabase backup, Google Drive upload):');
    const probe = async (label, url) => {
      try { const r = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(8000) }); note(r.status < 500, `${label} reachable (HTTP ${r.status})`, ''); }
      catch (e) { note(false, `${label} NOT reachable (${(e.cause && e.cause.code) || e.message})`, 'Ask the host to allow outgoing HTTPS (port 443) for Node.js apps, or use SMTP in Admin -> Settings for e-mail.'); }
    };
    await probe('EmailJS', 'https://api.emailjs.com/');
    await probe('Google (Drive script)', 'https://script.google.com/');
    if (env.SUPABASE_URL) await probe('Supabase', env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/');
  }

  console.log(`\n  ${bad ? `${bad} item(s) to fix (marked TODO).` : 'All required checks passed.'}${warn ? ` ${warn} optional warning(s).` : ''}\n`);
  process.exit(bad ? 1 : 0);
})();

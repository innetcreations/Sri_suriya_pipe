'use strict';
/**
 * Builds the ZIP you upload to cPanel hosting (Webspace Kit and similar).
 *
 *   npm run webspace:pack                       (asks a few questions)
 *   node scripts/webspace-pack.js --domain example.com --email you@gmail.com --data yes
 *   node scripts/webspace-pack.js --update          (code only, for a site that is already online: no .env, no database)
 *
 * Result: webspace-package/sri-suriya-webspace.zip  +  webspace-package/SETUP-STEPS.txt
 * The ZIP holds the site, a ready production .env (secret key, domain, admin login) and - if you say yes - your current
 * local content and settings. It does NOT hold node_modules (the hosting panel installs them) or tests.
 * Keep the ZIP private and delete it after uploading: it contains your admin password and secret key.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { ZipWriter } = require('./lib-zip');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'webspace-package');

// ---------------------------------------------------------------- arguments
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) { const k = a.slice(2); const v = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : 'yes'; args[k] = v; }
}
const interactive = process.stdin.isTTY && !args['no-prompt'];

async function ask(rl, q, def) {
  if (!interactive) return def;
  return new Promise((res) => rl.question(`  ${q}${def ? ` [${def}]` : ''}: `, (a) => res((a || '').trim() || def || '')));
}
const readEnvFile = (f) => {
  const out = {};
  try { for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i); if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); } } catch { /* none */ }
  return out;
};
const strongPassword = () => {
  const pick = (set, n) => Array.from({ length: n }, () => set[crypto.randomInt(set.length)]).join('');
  const chars = pick('abcdefghjkmnpqrstuvwxyz', 6) + pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 4) + pick('23456789', 4) + pick('!@#$%*-_', 2);
  return chars.split('').sort(() => crypto.randomInt(3) - 1).join('');
};

// ---------------------------------------------------------------- what goes into the ZIP
const FILES = ['app.js', 'server.js', 'cluster.js', 'package-lock.json', '.npmrc', '.htaccess', '.env.example', 'README.md', 'CHANGELOG.md'];
const DIRS = ['src', 'public'];
const SCRIPTS = ['doctor.js', 'reset-admin.js', 'setup-env.js', 'webspace-check.js'];
const DOCS = ['WEBSPACE_KIT.md', 'EMAILJS.md', 'GOOGLE_DRIVE.md', 'INTEGRATIONS.md'];
const SKIP = /(^|\/)(\.DS_Store|Thumbs\.db|\.gitkeep)$|\.log$/;

function* walk(dir, base = dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full, base);
    else if (e.isFile()) yield full;
  }
}

async function main() {
  console.log('\n  Webspace Kit / cPanel package builder\n');
  const rl = interactive ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
  const local = readEnvFile(path.join(root, '.env'));

  const mode = (args.update ? 'update' : await ask(rl, 'First upload of the site, or an update for a site that is already online? (first/update)', 'first')).toLowerCase();
  const update = /^u/.test(mode);
  let domain = ''; let email = ''; let password = ''; let wantData = false; let envText = '';

  if (!update) {
    domain = (args.domain || await ask(rl, 'Your domain (for example suriyapipes.com, without https://)', '')).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) { console.error('\n  Please give a valid domain such as suriyapipes.com (run again with --domain yourdomain.com).'); process.exit(1); }
    email = args.email || await ask(rl, 'Admin e-mail (you will sign in with this)', local.ADMIN_EMAIL || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('\n  Please give a valid e-mail (run again with --email you@gmail.com).'); process.exit(1); }
    password = args.password || local.ADMIN_PASSWORD || '';
    wantData = /^(y|yes|true|1)$/i.test(args.data || await ask(rl, 'Copy your current local content and settings to the server? (yes/no)', 'no'));
  }
  if (rl) rl.close();

  if (!update) {
    // the secret key must stay the same as the one that encrypted the settings in the local database
    let secret = local.APP_SECRET || ''; const secretFile = path.join(root, 'data', '.secret');
    if (!secret && wantData && fs.existsSync(secretFile)) secret = fs.readFileSync(secretFile, 'utf8').trim();
    if (!secret || secret.length < 32) secret = crypto.randomBytes(48).toString('hex');
    if (!password) password = strongPassword();

    const keep = ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'DRIVE_SCRIPT_URL', 'DRIVE_ADMIN_KEY', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'].filter((k) => local[k]);
    envText = [
      '# Production settings for Webspace Kit / cPanel (made by npm run webspace:pack). Keep this file private.',
      'NODE_ENV=production',
      `SITE_URL=https://${domain}`,
      `ALLOWED_HOSTS=${domain},www.${domain}`,
      `APP_SECRET=${secret}`,
      `ADMIN_EMAIL=${email}`,
      `ADMIN_PASSWORD=${password}`,
      'DB_DRIVER=auto',
      '# If the Admin -> Health page says visitor addresses look like a proxy, ask your host which header carries the visitor address and set it here:',
      '# CLIENT_IP_HEADER=x-real-ip',
      ...keep.map((k) => `${k}=${local[k]}`),
      '',
    ].join('\n');
  }

  // ---------------------------------------------------------------- build
  fs.mkdirSync(outDir, { recursive: true });
  const zipFile = path.join(outDir, update ? 'sri-suriya-update.zip' : 'sri-suriya-webspace.zip');
  try { fs.unlinkSync(zipFile); } catch { /* new */ }
  const zip = new ZipWriter(zipFile);
  const stamp = new Date();
  const addFile = (rel) => { const f = path.join(root, rel); if (fs.existsSync(f) && !SKIP.test(rel)) zip.add(rel, fs.readFileSync(f), stamp); };

  FILES.forEach(addFile);
  for (const d of DIRS) for (const f of walk(path.join(root, d))) addFile(path.relative(root, f));
  SCRIPTS.forEach((s) => addFile(`scripts/${s}`));
  DOCS.forEach((s) => addFile(`docs/${s}`));
  for (const f of walk(path.join(root, 'docs', 'drive'))) addFile(path.relative(root, f));
  for (const f of walk(path.join(root, 'docs', 'supabase'))) addFile(path.relative(root, f));

  // package.json without the build-only tools (esbuild, three, fonts): faster, smaller install on the host
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  delete pkg.devDependencies; for (const k of Object.keys(pkg.scripts)) if (/^(build:|dev$|test$|audit$)/.test(k)) delete pkg.scripts[k];
  zip.add('package.json', JSON.stringify(pkg, null, 2) + '\n', stamp);
  if (!update) { zip.add('.env', envText, stamp); zip.add('data/.gitkeep', '', stamp); }

  let dataNote = update ? 'Update: code only. Your .env and your data on the server are NOT touched.' : 'Fresh site: default content, 1 admin account (from the .env).';
  if (wantData) {
    const dbFile = path.join(root, 'data', 'app.db');
    if (!fs.existsSync(dbFile)) { console.log('  (no local database found in data/ - building a fresh site instead)'); }
    else {
      const tmp = path.join(outDir, '.app-copy.db');
      try {
        const ns = require('../src/db-nodesqlite');
        let ok = false;
        try { const d = require('better-sqlite3')(dbFile, { readonly: true }); await d.backup(tmp); d.close(); ok = true; } catch { /* use the built-in SQLite */ }
        if (!ok) { const d = ns.open(dbFile); await d.backup(tmp); d.close(); }
        zip.add('data/app.db', fs.readFileSync(tmp), stamp);
        dataNote = 'Your current local content, settings and admin users are included (data/app.db).';
      } finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
    }
  }
  const count = zip.close();
  const sizeKb = Math.round(fs.statSync(zipFile).size / 1024);

  const steps = fs.existsSync(path.join(root, 'docs', 'WEBSPACE_KIT.md')) ? 'Full guide: docs/WEBSPACE_KIT.md (also inside the ZIP).' : '';
  const first = `SRI SURIYA - UPLOAD CHECKLIST FOR ${domain}
==================================================
ZIP made ${new Date().toISOString()}  (${count} files, ${sizeKb} KB)   ${dataNote}

In cPanel (Webspace Kit):
 1. File Manager -> go to your HOME folder (not public_html). Create a folder:  suriya-app
 2. Upload sri-suriya-webspace.zip into suriya-app, then right-click -> Extract.
    (Settings -> tick "Show Hidden Files" so you can see .env)
 3. Software -> Setup Node.js App -> Create Application:
      Node.js version : 22 or newer (the highest offered)
      Application mode: Production
      Application root: suriya-app
      Application URL : ${domain}
      Startup file    : app.js
 4. Click "Run NPM Install", wait until it finishes, then click "Restart".
 5. SSL/TLS Status -> Run AutoSSL; Domains -> Force HTTPS Redirect ON.
 6. Open https://${domain}/admin and sign in with the e-mail below. Then Admin -> Health.
 7. Delete sri-suriya-webspace.zip from the server and from your PC (it holds your admin password).

Admin e-mail : ${email}
${steps}
`;
  const upd = `SRI SURIYA - UPDATE CHECKLIST
==============================
ZIP made ${new Date().toISOString()}  (${count} files, ${sizeKb} KB)   ${dataNote}

 1. cPanel -> File Manager -> open the suriya-app folder.
 2. Upload sri-suriya-update.zip -> right-click -> Extract (say yes to overwrite). Your .env and data/ are not in this ZIP.
 3. Only if the update notes say package.json changed: Setup Node.js App -> Run NPM Install.
 4. Setup Node.js App -> Restart.
 5. Open the site, then Admin -> Health. Delete the ZIP.
`;
  fs.writeFileSync(path.join(outDir, update ? 'UPDATE-STEPS.txt' : 'SETUP-STEPS.txt'), update ? upd : first);

  console.log(`\n  Done: ${path.relative(root, zipFile)}   (${count} files, ${sizeKb} KB)`);
  console.log(`  ${dataNote}`);
  if (!update) {
    console.log('\n  Admin sign-in for the new site');
    console.log(`    Address : https://${domain}/admin`);
    console.log(`    E-mail  : ${email}`);
    console.log(`    Password: ${args.password || local.ADMIN_PASSWORD ? '(the one in your .env)' : password}`);
    console.log(wantData ? '    (your existing users keep their own passwords - the ones from your local site)' : '    (change it after the first sign-in: Admin -> My account)');
  }
  console.log(`\n  Next: follow webspace-package/${update ? 'UPDATE-STEPS.txt' : 'SETUP-STEPS.txt'}. Delete the ZIP after uploading.\n`);
}

main().catch((e) => { console.error('\n  Could not build the package:', e.message); process.exit(1); });

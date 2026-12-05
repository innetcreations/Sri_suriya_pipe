'use strict';
// Hosting tests for cPanel / Passenger style web hosts (Webspace Kit): several copies of the app sharing one data folder,
// no native database module, Passenger start-up, visitor-address header, and the upload package.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { startServer, Client, OWNER } = require('./helpers');

const ROOT = path.resolve(__dirname, '..');
const http = require('node:http');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// fetch() cannot change the Host header, so use node:http to ask for a given site name
const hreq = (p, pth, host) => new Promise((resolve, reject) => {
  const rq = http.request({ host: '127.0.0.1', port: p, path: pth, headers: { host } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  rq.on('error', reject); rq.end();
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ssp-ws-'));
const port = () => 3900 + Math.floor(Math.random() * 90) * 3 + Math.floor(Math.random() * 3);

test('three copies starting at the same moment share one database safely (cPanel may start several)', async () => {
  const dir = tmp(); const env = { DATA_DIR: path.join(dir, 'data'), UPLOAD_DIR: path.join(dir, 'up') };
  const servers = await Promise.all([startServer({ env }), startServer({ env }), startServer({ env })]);
  try {
    for (const s of servers) assert.doesNotMatch(s.log(), /UNIQUE|SQLITE_BUSY|database is locked|\[fatal\]|uncaughtException/i, 'no start-up crash');
    const admins = await Promise.all(servers.map(async (s) => { const c = new Client(s.base); const r = await c.login(OWNER.email, OWNER.password); return { c, status: r.status }; }));
    for (const a of admins) assert.equal(a.status, 302, 'admin can sign in on every copy');
    const created = servers.filter((s) => /FIRST RUN/.test(s.log())).length;
    assert.equal(created, 1, 'only one copy creates the first admin');

    // a change made through copy 1 shows on copy 2 (cache version lives in the database)
    const [a1] = admins; const csrf = await a1.c.csrf();
    const save = await a1.c.post('/admin/settings/general', { site_name: 'Shared Name 42' });
    assert.equal(save.status, 302);
    let seen = false;
    for (let i = 0; i < 12 && !seen; i++) { await sleep(500); seen = (await new Client(servers[1].base).get('/')).text.includes('Shared Name 42'); }
    assert.ok(seen, 'edit made on one copy appears on another copy');
    assert.ok(csrf);

    // a session created on copy 1 is accepted by copy 3
    const onThree = new Client(servers[2].base); onThree.jar = new Map(a1.c.jar);
    assert.equal((await onThree.get('/admin')).status, 200);
  } finally { for (const s of servers) await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('data survives a restart (the host stops idle apps)', async () => {
  const dir = tmp(); const env = { DATA_DIR: path.join(dir, 'data'), UPLOAD_DIR: path.join(dir, 'up') };
  let s = await startServer({ env });
  const c = new Client(s.base); await c.login(OWNER.email, OWNER.password);
  await c.post('/admin/settings/general', { site_name: 'Persisted Name 77' });
  await s.stop();
  s = await startServer({ env });
  try {
    assert.match((await new Client(s.base).get('/')).text, /Persisted Name 77/);
    assert.equal((await new Client(s.base).login(OWNER.email, OWNER.password)).status, 302, 'login still works after restart');
    assert.doesNotMatch(s.log(), /FIRST RUN/, 'no second admin is created');
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('works without better-sqlite3 by using the SQLite built into Node', async () => {
  const s = await startServer({ env: { NODE_OPTIONS: `--require ${path.join(__dirname, 'fixtures', 'block-better-sqlite3.js')}` } });
  try {
    assert.match(s.log(), /built-in SQLite/);
    const c = new Client(s.base); assert.equal((await c.login(OWNER.email, OWNER.password)).status, 302);
    const h = await c.get('/admin/health'); assert.equal(h.status, 200); assert.match(h.text, /node-sqlite/);
    // write + read + transaction paths: create content, reorder, enquiry
    const tok = JSON.parse((await new Client(s.base).get('/api/form-token')).text).token; await sleep(2800);
    const enq = await new Client(s.base).req('/api/enquiry', { method: 'POST', json: { name: 'Ws Visitor', phone: '9876543210', product: 'x', message: 'hi', _ft: tok, type: 'quote' } });
    assert.equal(enq.status, 200);
    assert.match((await c.get('/admin/enquiries')).text, /Ws Visitor/);
    // database download uses db.backup() (VACUUM INTO on this engine)
    const bk = await c.post('/admin/backup/database', {}); assert.equal(bk.status, 200);
    assert.ok(Buffer.from(bk.text, 'latin1').subarray(0, 15).toString() === 'SQLite format 3', 'a real SQLite file is downloaded');
  } finally { await s.stop(); }
});

test('Passenger (cPanel Node.js) start-up through app.js', async () => {
  const dir = tmp(); const p = port();
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, FAKE_PASSENGER_PORT: String(p), DATA_DIR: path.join(dir, 'data'), UPLOAD_DIR: path.join(dir, 'up'),
    SITE_URL: 'https://suriyapipes.example', ALLOWED_HOSTS: 'suriyapipes.example', ADMIN_EMAIL: OWNER.email, ADMIN_PASSWORD: OWNER.password,
    APP_SECRET: 'a'.repeat(48), NODE_OPTIONS: `--require ${path.join(__dirname, 'fixtures', 'fake-passenger.js')}` };   // NODE_ENV is deliberately NOT set
  const proc = spawn(process.execPath, ['app.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { try { up = (await hreq(p, '/healthz', 'suriyapipes.example')) === 200; } catch { /* not yet */ } if (!up) await sleep(200); }
    assert.ok(up, 'site answers\n' + log);
    assert.match(log, /listen called with number, function/, 'uses the plain listen(port, callback) form that Passenger understands');
    assert.match(log, /started under Passenger/);
    assert.match(log, /production/, 'production mode is detected without NODE_ENV');
    assert.equal(await hreq(p, '/', 'suriyapipes.example'), 200);
    assert.equal(await hreq(p, '/', 'evil.example'), 421, 'other host names are refused');
  } finally { proc.kill('SIGTERM'); await sleep(500); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLIENT_IP_HEADER makes the real visitor address visible behind a proxy', async () => {
  const s = await startServer({ env: { CLIENT_IP_HEADER: 'x-real-ip', NODE_ENV: 'production', SITE_URL: 'https://suriyapipes.example', APP_SECRET: 'b'.repeat(48) } });
  try {
    const c = new Client(s.base);
    const lp = await c.get('/admin/login', { headers: { 'x-real-ip': '203.0.113.9', host: 'suriyapipes.example' } });
    assert.equal(lp.status, 200);
    const lt = (lp.text.match(/name="_lt" value="([^"]+)"/) || [])[1];
    await c.req('/admin/login', { method: 'POST', form: { email: OWNER.email, password: OWNER.password, _lt: lt }, headers: { 'x-real-ip': '203.0.113.9' } });
    const h = await c.get('/admin/health', { headers: { 'x-real-ip': '203.0.113.9' } });
    assert.match(h.text, /203\.0\.113\.9/);
    assert.match(h.text, /from x-real-ip/);
  } finally { await s.stop(); }
});

// -------- upload package
function readZip(file) {
  const b = fs.readFileSync(file); let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  const n = b.readUInt16LE(e + 10); let p = b.readUInt32LE(e + 16); const out = new Map();
  for (let i = 0; i < n; i++) {
    const method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), csize = b.readUInt32LE(p + 20), size = b.readUInt32LE(p + 24);
    const nl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl);
    const lnl = b.readUInt16LE(off + 26), lel = b.readUInt16LE(off + 28); const start = off + 30 + lnl + lel;
    const raw = b.subarray(start, start + csize); const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.equal(data.length, size, 'size of ' + name); assert.equal(zlib.crc32(data) >>> 0, crc, 'crc of ' + name);
    out.set(name, data); p += 46 + nl + el + cl;
  }
  return out;
}

test('npm run webspace:pack builds a clean upload ZIP', () => {
  const { spawnSync } = require('node:child_process');
  const outDir = path.join(ROOT, 'webspace-package');
  const had = fs.existsSync(outDir);
  try {
    const r = spawnSync(process.execPath, ['scripts/webspace-pack.js', '--domain', 'https://www.Suriyapipes.com/', '--email', 'owner@suriyapipes.com', '--data', 'no', '--no-prompt'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, APP_SECRET: '' } });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const z = readZip(path.join(outDir, 'sri-suriya-webspace.zip'));
    const names = [...z.keys()];
    for (const need of ['app.js', 'server.js', 'package.json', 'package-lock.json', '.env', '.htaccess', '.npmrc', 'src/db.js', 'src/db-nodesqlite.js', 'public/sw.js', 'docs/WEBSPACE_KIT.md', 'scripts/webspace-check.js']) assert.ok(z.has(need), 'ZIP contains ' + need);
    for (const bad of names.filter((n) => /^(node_modules|tests|\.git|api|netlify)\//.test(n) || /\.bat$|vercel\.json|netlify\.toml/.test(n))) assert.fail('ZIP must not contain ' + bad);
    const env = z.get('.env').toString();
    assert.match(env, /^SITE_URL=https:\/\/suriyapipes\.com$/m);
    assert.match(env, /^ALLOWED_HOSTS=suriyapipes\.com,www\.suriyapipes\.com$/m);
    assert.match(env, /^APP_SECRET=[0-9a-f]{96}$/m);
    assert.match(env, /^NODE_ENV=production$/m);
    const pw = (env.match(/^ADMIN_PASSWORD=(.+)$/m) || [])[1]; assert.ok(pw && pw.length >= 12);
    const pkg = JSON.parse(z.get('package.json').toString());
    assert.equal(pkg.devDependencies, undefined, 'build-only tools are not installed on the host');
    assert.ok(pkg.optionalDependencies && pkg.optionalDependencies['better-sqlite3'], 'native database module is optional');
    assert.equal(pkg.main, 'app.js');
    // update mode: code only - must never overwrite the server's .env or database
    const u = spawnSync(process.execPath, ['scripts/webspace-pack.js', '--update', '--no-prompt'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(u.status, 0, u.stderr + u.stdout);
    const uz = readZip(path.join(outDir, 'sri-suriya-update.zip'));
    assert.ok(uz.has('app.js') && uz.has('src/db.js'));
    assert.ok(![...uz.keys()].some((n) => n === '.env' || /^data\//.test(n)), 'update ZIP has no .env and no data');
  } finally { if (!had) fs.rmSync(outDir, { recursive: true, force: true }); }
});

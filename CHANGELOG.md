# Changelog

Newest first. **Launcher** = `suriya.bat`. When you apply an update with `suriya.bat` (option "Apply an update"), your database, `.env` and the pictures in `public/assets/uploads|images|videos|brand` are never overwritten.

## Website 2.2.0 / Launcher 1.2.0 – 2026-12-01

**Do the files `content` and `themes` change?** No. Your admin edits, `src/themes.js` and your content are untouched. `package.json` **did** change (the two native database packages became *optional*): run **Run NPM Install** / `npm install` once after applying this update.

### Hosting on Webspace Kit / cPanel (new)
- **`app.js`** - start-up file for cPanel "Setup Node.js App" (Phusion Passenger). If the site cannot start, the reason is written to `startup-error.log`.
- **Passenger-safe start**: production mode is detected automatically; the server uses the plain `listen(port)` form Passenger expects.
- **No native module needed**: `better-sqlite3` and `libsql` are now *optional* packages. When better-sqlite3 cannot be installed or loaded (common on shared hosting) the app uses the SQLite that is built into Node 22.13+ (`DB_DRIVER=auto`). New `src/db-nodesqlite.js`; `DB_DRIVER=node-sqlite` forces it.
- **Several copies at once**: hosts may start more than one copy of the app. A start-up lock (`data/.init.lock`) makes sure only one creates tables, content and the first admin. (Without it, 3 simultaneous starts crashed with `UNIQUE constraint failed: users.email`.)
- **Real visitor address**: new `CLIENT_IP_HEADER` setting, for hosts that put a proxy in front. Admin → Health shows your own address as the site sees it and warns when it looks like a proxy.
- **Admin → System → Health** has a new *Hosting* card and three new checks (app folder outside `public_html`, `SITE_URL` is not localhost, real visitor address).
- **`npm run webspace:pack`** / `suriya.bat` option **16**: builds `webspace-package/sri-suriya-webspace.zip` (site + production `.env` + optional copy of your local content) or, with *update*, a code-only ZIP that never touches the server's `.env` or data. Pure Node, no zip tool needed.
- **`npm run webspace:check`** (`-- --net` also tests outgoing internet): plain readiness list for the server.
- `.htaccess` safety net for Apache hosts, new guide **`docs/WEBSPACE_KIT.md`** (cPanel path, VPS path, Vercel-with-own-domain path, troubleshooting, a message to send to the host's support).
- Fixed: `src/db.js` used `fs` without importing it, so its folder creation silently did nothing.
- Tests: 57 -> 63 (`tests/webspace.test.js`): three simultaneous starts, edits shared between copies, restart keeps data, no-better-sqlite3 start, Passenger start, visitor-address header, upload ZIP. The whole suite also passes with `DB_DRIVER=node-sqlite`.
- Not tested on a real Webspace Kit server (the app was run in an imitation of cPanel/Passenger).

## Website 2.1.0 / Launcher 1.1.0 – 2026-11-20

**Do the files `content` and `themes` change?** The text content is not changed by the update (your admin edits stay). `src/themes.js` **did** change (helper-text colours are now always readable). Nothing to redo by hand.

### Home page
- The pipe picture is **removed** from the home page. The default hero is clean text with the two buttons.
- **Background video or picture**: Settings → Content Options (*Hero background video*, *Hero background picture / video poster*), strength of the dark layer in Settings → Appearance. Leave both empty for the text hero. (Old layout with the 3D pipes: Appearance → *Hero layout* → split.)
- The **theme-changer icon is hidden for visitors**. Themes are managed in Admin → Themes only (Settings → Appearance has the switch if you ever want visitors to choose).
- A one-time migration applies these defaults to existing sites; later changes you make in the admin are kept.

### Database
- **Supabase** copy of all text data (`src/supabase.js`, `docs/supabase/schema.sql`): restored on start, saved after every change, admin Integrations page with Test / Save / Load buttons. Env: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`.
- Pictures stay on Google Drive / local files; only their links are stored.
- **Where new uploads go** is now a setting: Automatic / Always Drive / Always local files (+ per-upload override).

### E-mail
- **EmailJS** sending from the server (enquiry → EmailJS → your Gmail), 1 request/second queue, Private Key support, **Send test e-mail** button, SMTP kept as fallback. Awaited on Vercel so the function is not frozen early. The enquiry is always saved first.

### Admin
- New **System → Integrations** page: what is connected and what is still to do.
- Dashboard warning on Vercel now mentions Supabase *or* Turso.

### SEO / accessibility / speed (Google Lighthouse, mobile, local)
- SEO **100** on Home, a keyword page, Products, Contact, Tamil home (was 92 on Home): descriptive link text on blog cards, footer headings in order, underlined cookie link, readable helper text on all 23 themes, darker WhatsApp button. Accessibility 96–100, Best Practices 100, Performance 88–99.

### Docs and tools
- New: `docs/INTEGRATIONS.md`, `docs/EMAILJS.md`; rewritten `README.md`; `ANTIGRAVITY_PROMPTS.md` now has connect-everything prompts that use your skills.
- `scripts/doctor.js`, `scripts/vercel-check.js`, `.env.example` know about Supabase.

### Launcher (suriya.bat 1.1.0)
- Updates also protect `public\assets\images`, `videos` and `brand` (and the same folders inside the ZIP), and the backup now includes them.
- The stop message says plainly that whatever is using the port is stopped.
- **Untested on Windows** (written and statically checked on Linux).

### Tests
- New tests: EmailJS (fake server), Supabase mirror (fake PostgREST: restore, two-way sync, outage safety, serverless mode, admin page), upload-storage modes, hero variants, hidden theme icon, theme contrast.

## Website 2.0.0 / Launcher 1.0.0 – 2026-11-19
- First full release: public site, admin CMS, 14 business + 9 festival themes, Tamil/English, SEO Centre with 7 keyword pages, consent-based visitor statistics, login history, Google Drive links and uploads, Vercel/Turso support, `suriya.bat`.

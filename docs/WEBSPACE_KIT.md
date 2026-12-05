# Hosting on Webspace Kit (cPanel) with your own domain

This guide puts the **whole** application (public site, admin panel, database, uploads, visitor statistics) on your own hosting.
Unlike Vercel, a normal web host keeps files on a permanent disk, so logins, edits, enquiries and statistics all stay.

> **What was checked and what was not.** The app was tested here by *imitating* cPanel's Node.js hosting (Phusion Passenger):
> three copies starting together, no native database module, restart without losing data, the upload ZIP. It has **not** been run on a real
> Webspace Kit server. The steps below follow cPanel's standard "Setup Node.js App" screen; your panel may word things slightly differently.

---

## 0. First, find out what your plan can run (2 minutes)

Webspace Kit's normal **Web Hosting** plans use **cPanel** and are built mainly for PHP / WordPress; their public pages do not mention Node.js.
This application is a **Node.js** app, so look in your cPanel:

1. Log in to cPanel (Client area → your hosting → *Login to cPanel*).
2. Search the page for **"Setup Node.js App"** (it is under *Software*).

| What you see | What to do |
|---|---|
| **Setup Node.js App is there** | Follow **Path A** below. This is the normal, cheapest way. |
| **It is not there** | Send support the message in section 7 and ask them to enable it. If they cannot, choose Path B or C. |
| Your plan is a **VPS** (you get root / SSH) | Follow **Path B**. |

If Node.js cannot run on your plan, you have two good options:
* **Path B - Webspace Kit VPS** (from about US$15/month at the time of writing). Runs everything, same features.
* **Path C - keep the app on Vercel (free) and point your own domain to it.** Your Webspace Kit plan can still keep the domain and e-mail.

---

## Path A - cPanel "Setup Node.js App"

### A1. Build the upload ZIP on your computer
1. Double-click `suriya.bat` → choose **16** (*Make the upload ZIP for Webspace Kit*).
   (Or run `npm run webspace:pack`.)
2. Answer the questions:
   * your domain, for example `suriyapipes.com`
   * the admin e-mail you will sign in with
   * *Copy your current local content and settings?* → **yes** if you already edited the site on your PC, **no** for a fresh site.
3. You get `webspace-package/sri-suriya-webspace.zip` and `webspace-package/SETUP-STEPS.txt`.
   The password for the admin account is shown once in the window. **Write it down.**

### A2. Upload and extract
1. cPanel → **File Manager** → go to your **home folder** (the one that contains `public_html`).
   **Do not** use `public_html`. Create a folder called `suriya-app`.
2. Open `suriya-app` → **Upload** the ZIP → right-click it → **Extract**.
3. File Manager → *Settings* (top right) → tick **Show Hidden Files**. You should now see `.env` and `.htaccess`.

### A3. Create the Node.js application
cPanel → **Setup Node.js App** → **Create Application**:

| Field | Value |
|---|---|
| Node.js version | the **highest** offered (22 or newer needed) |
| Application mode | Production |
| Application root | `suriya-app` |
| Application URL | your domain (and, if you want, a second app entry is **not** needed for `www`) |
| Application startup file | `app.js` |

Press **Create**, then **Run NPM Install** (wait for it to finish), then **Restart**.

> If *Run NPM Install* fails on a native module, ignore it: the app falls back to the SQLite that is built into Node 22.13+.
> If Node.js 22 is not offered at all, ask support for it (section 7).

### A4. Turn on HTTPS
cPanel → **SSL/TLS Status** → *Run AutoSSL* for your domain and `www`. Then cPanel → **Domains** → switch **Force HTTPS Redirect** on.
The admin login only works over `https://` (secure cookies).

### A5. Open the site
* `https://yourdomain.com` - the website
* `https://yourdomain.com/admin` - sign in with the e-mail and password from step A1
* Admin → **System → Health**: every line should show a green tick. This page shows what the server sees, so it is also your checking tool.
  * *Database engine* says `better-sqlite3` or `node-sqlite` - both are fine.
  * *Your address, as the site sees it* must be **your own public address**. If it looks like a proxy address (starts with 127., 10., 192.168.) the host hides visitor addresses from the app; see section 4.

### A6. Clean up
Delete `sri-suriya-webspace.zip` from the server and from your PC. It contains your admin password and secret key.

---

## Path B - Webspace Kit VPS (Ubuntu / Debian)

```bash
# as root on a fresh Ubuntu 22.04/24.04
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs nginx unzip
npm install -g pm2
adduser --disabled-password suriya && su - suriya
mkdir app && cd app && unzip ../sri-suriya-webspace.zip      # upload the ZIP from step A1 first
npm install --omit=dev
echo 'HOST=127.0.0.1' >> .env && echo 'PORT=3000' >> .env      # only nginx may talk to the app
pm2 start app.js --name suriya && pm2 save && exit
pm2 startup systemd -u suriya --hp /home/suriya               # run the command it prints, as root
```

`/etc/nginx/sites-available/suriya` (then `ln -s` into `sites-enabled`, `nginx -t`, `systemctl reload nginx`):

```nginx
server {
  server_name yourdomain.com www.yourdomain.com;
  client_max_body_size 70m;                      # video uploads
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```
Then `apt-get install -y certbot python3-certbot-nginx && certbot --nginx -d yourdomain.com -d www.yourdomain.com`.
A VPS is also where `npm run start:cluster` (several workers) is worth using: set `WORKERS=2` in `.env`.

## Path C - keep Vercel, use your own domain

Follow `docs/VERCEL_DEPLOYMENT.md` (Supabase is **required** there), then Vercel → Project → Settings → **Domains** → add your domain.
At your registrar (or in cPanel → *Zone Editor*) add the records Vercel shows. Set `SITE_URL` and `ALLOWED_HOSTS` in Vercel to your domain.

---

## 4. Settings that matter (`.env` in the app folder)

| Setting | Meaning |
|---|---|
| `NODE_ENV=production` | live mode (the app also detects Passenger by itself) |
| `SITE_URL=https://yourdomain.com` | used for links, the sitemap, canonical tags, e-mails. **Must be https and your real domain.** |
| `ALLOWED_HOSTS=yourdomain.com,www.yourdomain.com` | other host names are refused |
| `APP_SECRET=...` | 96 random characters. **Never change it** after the site has data: it unlocks saved passwords and EmailJS keys. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | used only to create the first admin |
| `DB_DRIVER=auto` | `auto` (recommended), `better-sqlite3`, `node-sqlite` |
| `CLIENT_IP_HEADER` | only if Admin → Health says visitor addresses look like a proxy. Ask support which header carries the visitor address (`x-real-ip`, `cf-connecting-ip`, ...). Set it **only** for a header your own host or Cloudflare adds. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | optional: an off-site copy of your text data (a second backup) |
| `DRIVE_SCRIPT_URL`, `DRIVE_ADMIN_KEY` | optional: Google Drive uploads |

After changing `.env`: Setup Node.js App → **Restart**.

## 5. Everyday work

* **Edit content, pictures, themes, SEO** - in the admin. Nothing to upload. Uploads from Admin → Media are stored on the hosting disk (`public/assets/uploads`) or in Google Drive, as you choose.
* **Update the code later** - `suriya.bat` → 16 → choose **update** (no `.env`, no database in the ZIP, so nothing is overwritten) → upload → Extract (overwrite) → *Restart*. Run *NPM Install* only if the update notes say `package.json` changed.
* **Backups** - Admin → **Backup**: download the database and a content file every month. Also keep the hosting's own backup (cPanel → *Backup* / JetBackup) switched on.
* **Google** - after going live: Admin → **SEO Centre** → copy the sitemap address → add it in Google Search Console and Bing Webmaster Tools; check `https://yourdomain.com/robots.txt`.
* **E-mail from the contact form** - Admin → Settings → E-mail. EmailJS needs *Account → Security → "Allow EmailJS API for non-browser applications"* switched on. If your host blocks outgoing connections, use SMTP instead (host `mail.yourdomain.com`, port 465, the mailbox you made in cPanel → *Email Accounts*).

## 6. If something goes wrong

| Symptom | Look here | Fix |
|---|---|---|
| Page says the application could not start / blank / 503 | `startup-error.log` in the app folder (File Manager), and cPanel *Errors* | The log names the reason. Common: Node version below 22, *Run NPM Install* not done, `.env` missing. |
| `Cross-site request blocked` when saving | Admin address vs `SITE_URL` | Use exactly the address in `SITE_URL`; add the `www` form to `ALLOWED_HOSTS`. |
| You sign in and are sent back to the login page | HTTPS | Run AutoSSL, turn on *Force HTTPS Redirect*, make sure `SITE_URL` starts with `https://`. |
| Everyone seems to be "one visitor", or "Too many requests" for normal people | Admin → Health → *Your address* | Set `CLIENT_IP_HEADER` (section 4). |
| Upload says the folder is not writable | File Manager → right-click `public/assets/uploads` → permissions | 755 (or 775), owned by your account. |
| E-mails not arriving | Admin → Settings → *Send test e-mail* | Fix the message it shows (EmailJS toggle, or switch to SMTP). |
| Slow or "Resource limit reached" | cPanel → *Resource Usage* | The app needs about 100-150 MB. Shared plans with a 512 MB limit work; very small plans may not. |

Run `npm run webspace:check` in cPanel → *Terminal* (if your plan has one) for a plain list of what is missing; add `-- --net` to test outgoing internet access.

## 7. Message to send to Webspace Kit support (copy and paste)

> Hello, I have a hosting plan with my own domain `YOURDOMAIN`. I need to run a Node.js 22 application with the cPanel feature
> "Setup Node.js App" (CloudLinux Node.js Selector / Phusion Passenger).
> 1. Is "Setup Node.js App" enabled on my plan? If not, can you enable it?
> 2. Is Node.js 22 or newer available in the selector?
> 3. Can Node.js applications make outgoing HTTPS connections (port 443)?
> 4. Which request header carries the real visitor IP address to the application (for example X-Real-IP or X-Forwarded-For)?
> 5. What are the memory and process limits for my plan?
> Thank you.

Their answers tell you which path to use, and answer 4 is the value for `CLIENT_IP_HEADER` if you need it.

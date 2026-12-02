# MPL Tasks — Employee Performance Tracker

A phone app for MPL Steel Pipes: tasks, deadlines and reward points, with a Team view and a quick task-assign screen for managers.
Google Sheets stays the database and Google Apps Script stays the backend.

**No build step and nothing to compile.** GitHub Pages serves these files as they are, so there's no pipeline that can fail.
Staff install it from Chrome like any app, with your MPL icon, full screen, and offline viewing.

---

## Step 1 — Backend (Apps Script), about 15 minutes

1. Open the task Google Sheet → **Extensions → Apps Script**.
2. Paste in the 5 files from the `apps-script/` folder: `Code.gs`, `Rewards.gs`, `Notifications.gs`, `Api.gs` (Script files) and `Index.html` (HTML file).
3. **Deploy → Manage deployments → ✏️ Edit → Version: New version**, *Execute as* **Me**, *Who has access* **Anyone** → **Deploy**.
   (If you have no deployment yet: **Deploy → New deployment → Web app** with the same settings.)
4. In the toolbar, select **`checkMobileApiSetup`** → **Run** → open the **Execution log**. Every line must be ✅.
   Copy the web-app URL it shows (ends with `/exec`).

> If it says the API needs a Google login and **Anyone** isn't offered, ask IT to allow Apps Script web apps to be shared outside the organisation. The app can't work without this.

## Step 2 — Put the app online (GitHub Pages), about 10 minutes

1. On GitHub, create a **new public repository** named **`bo1-cpu.github.io`** (exactly your username + `.github.io`).
   The app will then live at **https://bo1-cpu.github.io/**.
2. **Add file → Upload files**. Drag in **everything inside this folder** (`index.html`, `app.js`, `fonts/`, `icons/` and the rest) → **Commit changes**.
3. Open `config.js` in the repo → ✏️ → paste your `/exec` URL between the quotes on the `APPS_SCRIPT_URL` line → **Commit changes**.
4. **Settings → Pages** → *Source*: **Deploy from a branch** → Branch **main**, folder **/ (root)** → **Save**.
5. Wait 1–2 minutes, then open **https://bo1-cpu.github.io/**.

## Step 3 — Install on phones

- **Android (Chrome):** open the link → tap **Install** when prompted, or ⋮ menu → **Install app**. The MPL icon appears on the home screen.
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**.
- In the Sheet's **Settings** tab, set `PORTAL_URL` to `https://bo1-cpu.github.io/` so the "Open portal" buttons in emails and WhatsApp messages open the app.

Updates: edit or upload files on GitHub. Phones pick up the new version the next time the app opens. No reinstalling.

## Optional — an APK file

If you need an actual `.apk` (for example to share as a file):

1. Go to **pwabuilder.com** → enter `https://bo1-cpu.github.io/` → **Package for stores → Android → Generate**.
2. Download the zip. It contains the signed APK, a **signing key** (keep it private) and `assetlinks.json`.
3. In your repo: **Add file → Create new file** → name it `.well-known/assetlinks.json` → paste in the contents of that `assetlinks.json` → Commit.
   This removes the browser address bar from the APK version.

## Trying it without a server

Leave `APPS_SCRIPT_URL` empty and the app runs with sample data.
Sign in as `MGR001` (manager) or `EMP001` (employee) with any password.

## Files

| File | What it is |
|---|---|
| `index.html`, `app.css`, `app.js` | The app |
| `api.js` | Connection to Apps Script (with an automatic fallback route) |
| `config.js` | **Your one setting:** the Apps Script URL |
| `demo.js` | Sample data for preview mode |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable-app and offline support |
| `img/`, `fonts/` | MPL logo and the Barlow typeface |
| `apps-script/` | Backend files to paste into Apps Script (not used by GitHub) |
| `_config.yml` | Lets GitHub Pages serve `.well-known/` for the optional APK |

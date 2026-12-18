# Android APK CI Build Guide

## 1. Generate the Signing Keystore (One-Time)
1. Go to **GitHub → Actions → Create Android Keystore** (`.github/workflows/create-keystore.yml`).
2. Click **Run workflow** and wait for it to finish.
3. Download the **`keystore-private`** zip artifact (expires automatically after 1 day).
4. Record the SHA-256 fingerprint printed in the job log if needed for OAuth/Google Sign-In configuration.

## 2. Add the 4 GitHub Actions Secrets
Open **GitHub → Settings → Secrets and variables → Actions** and add these 4 repository secrets using the files inside `keystore-private.zip`:

- `ANDROID_KEYSTORE_BASE64` — full text inside `keystore.base64`
- `ANDROID_KEY_ALIAS` — alias from `secrets.txt` (`pustak`)
- `ANDROID_KEYSTORE_PASSWORD` — keystore password from `secrets.txt`
- `ANDROID_KEY_PASSWORD` — key password from `secrets.txt`

After saving the secrets, **delete the `keystore-private` artifact and delete that workflow run**.

> **WARNING: Back up your keystore and never lose it.**
> Store `keystore.base64` and `secrets.txt` in a password manager or encrypted offline backup. Android requires every future update of an installed APK to be signed with the exact same key—if you lose it, users must uninstall the app (losing local device data unless synced/exported) before installing a newly signed build.

## 3. Build & Download the APK on Your Phone
- Every push to `main` (or manual run of **Build Android APK**) runs type-checking, tests, builds the web bundle, signs the release APK, uploads it as a 30-day artifact (`Pustak-Hub-v<versionName>.apk`), and publishes it directly under **GitHub → Releases** as the **Latest** release.
- On your Android phone, open **GitHub → Releases** (or tap the **Latest** release directly on the repo page), tap the `.apk` file under **Assets** to download it, and tap the downloaded file to install/upgrade (allow installing from your browser if prompted).

## 4. Optional Backend API URL (`API_BASE_URL`)
- To enable AI features and server-proxied sync inside the Android APK, **set GitHub repository variable `API_BASE_URL` for APK builds** (not a secret) under **GitHub → Settings → Secrets and variables → Actions → Variables** (e.g. `https://your-server.example.com`). The code defaults `VITE_API_BASE_URL` to an empty string (`''`) when unset.
- If `API_BASE_URL` is left empty, the APK still works offline for your local library, and AI actions display `"AI features need a server URL"`.
- `android/` is listed in `.gitignore` and generated automatically in CI via `npx cap add android` whenever missing (`appId: com.jaiz.pustakhub`, `appName: Pustak Hub`, HTTPS scheme, mixed/cleartext traffic disabled).

## 5. Launcher Icon & App Name
- The Android launcher icon is **fixed at install time** using the default **Orange Cream** logo (`resources/icon.png`, `resources/icon-foreground.png`, `resources/icon-background.png`, generated from `public/assets/logos/pushtak-hub-orange-cream.svg` via `node scripts/generate-icon-assets.mjs`) and **cannot follow the in-app logo setting** (which only changes the logo inside the web UI and browser favicon).
- In CI, `@capacitor/assets@4.0.0` generates all Android `mipmap-*` square, round, and adaptive icon resources after `npx cap add android` and before `assembleRelease`, and `strings.xml` sets `app_name` to `Pustak Hub`.

## 6. Google Drive Sign-In Checklist (Manual Setup)
1. **Get your signing SHA-1**: Run **GitHub → Actions → Show Android Keystore Fingerprints** and copy the `SHA1:` value (only SHA-1 and SHA-256 are printed).
2. **Create the Android OAuth client** in [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials → Create Credentials → OAuth client ID → Android**:
   - Package name: `com.jaiz.pustakhub`
   - SHA-1 certificate fingerprint: paste the `SHA1` from step 1.
   - Save and copy the **Android Client ID**.
3. **Configure the OAuth consent screen** (**APIs & Services → OAuth consent screen**):
   - Add scope: `https://www.googleapis.com/auth/drive.appdata` (plus `email` and `profile`).
   - While in **Testing** mode, add your Google account(s) under **Test users**.
4. **Configure the Web OAuth client** (**Credentials → OAuth 2.0 Client IDs → Web application**):
   - Under **Authorized JavaScript origins**, add your web app origin(s) (e.g. your deployed HTTPS domain and `http://localhost:3000` for local dev).
   - Copy the **Web Client ID** (used both by the browser GIS flow and as `serverClientId` / `webClientId` on Android).
5. **Add GitHub repository Variables** (**GitHub → Settings → Secrets and variables → Actions → Variables**, not Secrets):
   - `GOOGLE_WEB_CLIENT_ID` → Web Client ID (`*.apps.googleusercontent.com`)
   - `GOOGLE_ANDROID_CLIENT_ID` → Android Client ID (`*.apps.googleusercontent.com`)
   - `API_BASE_URL` → optional HTTPS server URL for AI/proxy features (leave blank for offline-only APK).

## 7. Optional settings
All variables below default to empty/off in code—leave them unset for local dev and the AI Studio preview. Only add them when deploying a standalone server or custom APK build.

- **`VITE_API_BASE_URL`** — Base HTTPS URL of your Express backend for APK builds (empty = offline-only APK; web uses same-origin `/api/*`). Example: `https://api.example.com`
- **`APP_TOKEN`** — Server-side shared token checked in constant time on `/api/gemini/*` and `/api/proxy/*` via the `X-App-Token` header (empty = token check disabled). Generate a random 32+ character value with `openssl rand -hex 24` (or `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`). Example: `9f3a7c1e4b2d8a6f0e5c3b1d9a7f4e2c8b6d0a3f5e7c9b1d`
- **`VITE_APP_TOKEN`** — Client build variable sent as `X-App-Token`; set it to the **same value** as `APP_TOKEN` (empty = header not sent). **Warning:** all `VITE_` values are embedded publicly inside the web/APK bundle and can be inspected by anyone, so this only deters casual abuse—never treat it as a real secret and always keep rate limits enabled.
- **`ALLOWED_WEB_ORIGINS`** — Comma-separated HTTPS web origin(s) allowed by CORS on `/api/gemini/*` and `/api/proxy/*` in addition to the built-in defaults (`capacitor://localhost`, `https://localhost`, same-origin host, and `APP_URL`). Example: `https://books.example.com,https://app.example.com`
- **`ENABLE_STRICT_CSP`** — Set to `true` on standalone web deployments to enable the strict `Content-Security-Policy` header (`script-src 'self'`, `frame-ancestors 'none'`, restricted `connect-src`, `img-src 'self' data: blob: https:`). Default is off (`false`) so the AI Studio preview iframe works. Example: `true`
- **`VITE_GOOGLE_WEB_CLIENT_ID`** — Optional override for the Google OAuth Web Client ID used by browser sign-in and Android `serverClientId`. Example: `1234567890-abcdef.apps.googleusercontent.com`
- **`VITE_GOOGLE_ANDROID_CLIENT_ID`** — Optional override for the Google OAuth Android Client ID. Example: `1234567890-ghijkl.apps.googleusercontent.com`

## 8. Final Audit State
- Single Capacitor config (`capacitor.config.json`, `com.jaiz.pustakhub`, `Pustak Hub`, HTTPS scheme, cleartext off).
- CI (`android-apk.yml`) runs `verify` (secret scan, `tsc --noEmit`, `vitest`, `vite build`, built-asset secret scan) before building and signing the APK.

## 9. Updates
- Every successful CI run updates the fixed **`latest-apk`** GitHub Release in place with the signed APK and **`version.json`** (`appId`, `versionName`, `versionCode`, `apkFile`, `sha256`, `builtAt`, plain-text `notes` from the last 5 commit subjects capped at 600 chars).
- `versionCode` comes from `github.run_number` so it always increases across builds.
- The Android app checks the public GitHub Releases API after idle (max once per 6 hours when online; manual **Check now** enforces a 60-second minimum interval), validates `version.json` with `zod`, restricts download URLs strictly to HTTPS on GitHub hosts, and opens the download link in the browser without auto-downloading or auto-installing.


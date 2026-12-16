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


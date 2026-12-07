# Md's Music

A custom Spotify player for Windows: glass themes, a PS3-style visualizer, lyrics, queue, Party (Jams), mini player and tray mode. It uses only Spotify's official Web API, and the official Spotify app plays the audio in the background.

## Install
Download `Mds Music_x.y.z_x64-setup.exe` from the latest [Release](../../releases/latest) and run it. Windows may say "Windows protected your PC": click **More info**, then **Run anyway**.

After that the app keeps itself up to date: it checks on start and installs new versions (Settings > Updates).

## Using it
- You need Spotify Premium.
- The app is in Spotify's Development Mode, so the owner adds up to 5 people in the Spotify developer dashboard (User Management) using the email on their Spotify account.
- For more people, anyone can create their own app at developer.spotify.com/dashboard (redirect URI `http://127.0.0.1:8888/callback`, Web API ticked) and paste their own Client ID in Settings.

## Releasing an update (owner)
1. Bump `version` in `src-tauri/tauri.conf.json`.
2. Push a tag with the same version, for example `v0.2.1`.
3. GitHub Actions builds the installer, signs the update and publishes the release. Installed apps pick it up automatically.

Needs two repository secrets (Settings > Secrets and variables > Actions): `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a backup of both. Without them, no update can be released.

## Build locally
Install Rust and Node.js, then double-click `build-and-install.bat` (or run `npm ci` and `npm run build`).

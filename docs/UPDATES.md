# In-app updates: signing keys and releases

Maddy can update itself. In **About → Check for updates**, when a newer release exists and this build can install it, an **Install and restart** button downloads the new version from the GitHub release, verifies its signature, installs it and restarts Maddy. Unsaved edits are not lost: they stay in the recovery drafts and come back after the restart.

Nothing is contacted at startup. Maddy talks to GitHub only when you click *Check for updates* or *Install*.

## How it works

1. **Check** (always available): Maddy asks the GitHub API for the latest published release of `atlantidezign/maddy` and compares it with the running version.
2. **Install** (needs signing): Maddy downloads `latest.json` from the latest release (`https://github.com/<owner>/<repo>/releases/latest/download/latest.json`). It lists, per platform, the installer URL and its **signature**. The downloaded file is installed only if the signature verifies against the **public key** stored in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`). A tampered or foreign file is rejected.
3. The signing keys are **yours**. The public key is committed; the private key never leaves your machine (or your GitHub secrets).

When the install is not possible, the *Install* button simply does not appear and the *Update* button opens the release page, as before. That happens when no public key is configured (a plain clone) and, on Linux, for every package except the **AppImage** (`.deb`/`.rpm` are updated by downloading the new package).

> The key pair that ships with the project belongs to the project owner. **If you fork or clone Maddy and want updates for your own builds, create your own key pair and point the build at your own repository** (below). Builds signed with your key accept only updates signed with your key.

## One-time setup: your own signing keys

Requirements: Node.js and the Tauri prerequisites (see the README).

### Windows (easiest)

Double-click `keygen.cmd` in the project folder. It runs `tauri signer generate`, asks you for a **password**, saves the private key to `%USERPROFILE%\.tauri\maddy.key` and writes the public key into `src-tauri/tauri.conf.json`.

### Any system, by hand

```bash
npx tauri signer generate -w ~/.tauri/maddy.key
```

Choose a password when asked. It creates two files: `maddy.key` (private, secret) and `maddy.key.pub` (public). Then put the public key into the config:

```bash
node scripts/set-pubkey.mjs ~/.tauri/maddy.key.pub
```

(or paste the content of `maddy.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`).

### After generating

- **Commit** the change to `src-tauri/tauri.conf.json` (the public key is not secret).
- **Back up** `maddy.key` and remember the password. If you lose either, copies already installed can never update again; they would need a manual reinstall with a new key.
- **Never** commit the private key (`*.key` is already in `.gitignore`).
- If you use your own repository, set `plugins.updater.endpoints` in `tauri.conf.json` and the `MADDY_RELEASES_REPO=owner/name` environment variable when building, so the check and the install both look at it.

## Publishing a release

1. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` (all three must match).
2. **Build signed.**
   - Windows: run `build.cmd`. If the key exists in `%USERPROFILE%\.tauri\maddy.key` it is used automatically (it asks for the password; or set `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` beforehand to skip the question). Without a key it builds the plain installers like before.
   - Other systems:
     ```bash
     export TAURI_SIGNING_PRIVATE_KEY=~/.tauri/maddy.key        # path or content
     export TAURI_SIGNING_PRIVATE_KEY_PASSWORD='your password'
     npm run tauri build -- --config src-tauri/tauri.updater.conf.json
     node scripts/make-latest-json.mjs
     ```
   `tauri.updater.conf.json` only switches on `bundle.createUpdaterArtifacts`, which makes the build also write the `.sig` files; it is kept separate so that a build without keys keeps working.
3. The build leaves everything to upload in **`release/v<version>/`**: the installers, their `.sig` files and `latest.json`. The script `scripts/make-latest-json.mjs` builds the manifest; run it on each OS you ship for (the same folder is extended: Windows, Linux AppImage, macOS each add their entry).
4. On GitHub create a release with the tag **`v<version>`** (the tag must match: the URLs in `latest.json` point to it), **publish it** (a draft or pre-release is not "latest") and attach every file from `release/v<version>/`, including `latest.json`.

Files used by the updater: Windows `Maddy_<version>_x64-setup.exe` (+ `.sig`), Linux `Maddy_<version>_amd64.AppImage` (+ `.sig`), macOS `Maddy.app.tar.gz` (+ `.sig`).

### GitHub secrets

You only need GitHub secrets if you build in GitHub Actions (this repository does not ship a workflow: releases are built by hand). In that case add `TAURI_SIGNING_PRIVATE_KEY` (the **content** of `maddy.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` under *Settings → Secrets and variables → Actions*, and pass `--config src-tauri/tauri.updater.conf.json` to the build.

## Testing an update

1. Install a build of an **older** version signed with your key (for example the 1.1.2 installer).
2. Raise the version (e.g. 1.1.3), build signed, create the release `v1.1.3` with the files above.
3. Start the old build → **About → Check for updates**: it reports *1.1.3 is available* with **Install and restart**. Click it: Maddy downloads, installs and restarts on 1.1.3 (Windows: the installer runs passively and Maddy reopens).
4. Failure cases to try: no network (offline message), a release without `latest.json` ("no newer signed update"), a wrong key (the install is refused and nothing changes).

## Troubleshooting

| Message | Cause |
| --- | --- |
| *This build has no update signing key* | `plugins.updater.pubkey` is empty: run `keygen.cmd` / `set-pubkey.mjs`, rebuild. |
| *On Linux the in-app install works only for the AppImage* | You run the `.deb`/`.rpm`/binary. Use the AppImage or download the package. |
| *No newer signed update is published yet* | The release has no `latest.json`, is a draft, or its version is not newer. |
| Signature error | The release was signed with a different key than the one in the installed app, or the `.sig` does not belong to that file. |
| `missing signature` while building | The build had no `TAURI_SIGNING_PRIVATE_KEY` or `tauri.updater.conf.json`. |

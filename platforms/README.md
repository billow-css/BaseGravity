# BaseGravity builds

[BaseGravity 3.0.0](../README.md#下载-basegravity-30) is workspace build 51. Desktop 1.0.0 embeds the same workspace as the portable web app. The root package version identifies BaseGravity. The desktop shell, kernel, iPad app and SDK keep their own versions. Run `python3 -B platforms/desktop/build.py workspace` to assemble the current checkout as `dist/workspace.html`.

For the local iPadOS build, see [iPad setup and touch controls](ipad/README.md). The app embeds the current workspace and has its own signing and installation process.

## Portable web app

**[Download BaseGravity 3.0.0](https://github.com/billow-css/BaseGravity/releases/download/workspace-b51/BaseGravity-3.0.0.zip)** · [Earlier downloads](../README.md#桌面版与更新)

Extract the ZIP, open `BaseGravity.html` in a recent Edge or Chrome, click the viewport and press **Q** to import your own model. No server, Node.js or additional kernel package is required.

To package the release, run `python3 -B platforms/web/build.py workspace-b51` in a Git checkout containing that tag. The script reads the runtime and licenses from the tag, verifies the kernel manifest and inlines resources in the original load order. The guide comes from `platforms/web/guide.txt`. Outputs are `dist/BaseGravity-3.0.0.zip` and its `.sha256` file. The legacy build uses the `2612LTS` tag. Check the extracted page offline with a fresh browser profile before uploading.

<a id="desktop-v010"></a>

## Desktop v1.0.0

| Target | Installer | Embedded runtime | Status |
| --- | --- | --- | --- |
| [macOS Apple Silicon](macos/README.md) | [DMG](https://github.com/billow-css/BaseGravity/releases/download/desktop-v1.0.0/BaseGravity-Desktop-1.0.0-macOS-arm64.dmg) | BaseGravity 3.0.0 · b51 | SwiftUI + WKWebView, ad-hoc signed, no notarization |
| [Windows x64](windows/README.md) | [Setup EXE](https://github.com/billow-css/BaseGravity/releases/download/desktop-v1.0.0/BaseGravity-Desktop-1.0.0-Windows-x64-Setup.exe) | BaseGravity 3.0.0 · b51 | Tauri 2 + WebView2, unsigned, Windows interaction testing pending |

[Desktop 0.1.0](https://github.com/billow-css/BaseGravity/releases/tag/desktop-v0.1.0) embeds workspace build 45. The [older macOS preview](https://github.com/billow-css/BaseGravity/releases/download/desktop-v0.0.1/BaseGravity-Desktop-0.0.1-macOS-arm64.zip) embeds 1.3.0. See the [Chinese guide](../README.md#桌面版与更新) for upgrade instructions.

## Desktop updates

Both native launchers embed a workspace generated from the same runtime allowlist as the portable page. Before building, validate [runtime/manifest.json](../runtime/manifest.json). The desktop application version is independent of the kernel label. Keep the Rust package version in sync with the desktop version.

Startup uses the bundled workspace or the last verified local version, then checks the latest 50 public GitHub releases without credentials. If the API is unavailable, the public Atom feed covers recent releases with the tag patterns below. Stable is the default. Preview also includes prereleases. Downloads are opt-in. Native shell updates link to GitHub. Workspace updates arrive as a single signed HTML payload including the kernel. No Git checkout or GitHub token is needed on the client.

When both updates are available, the launcher offers the native shell first. The user downloads and installs the matching installer from the releases page. A workspace update cannot replace the native launcher or add native bridges. Pushing a commit to `main` alone does not deliver either update.

### Publishing a new workspace

1. Increase the numeric build in `runtime/manifest.json` and refresh kernel hashes if needed. Keep the desktop version as the minimum compatible shell. Test the embedded app first.
2. Use Node.js 26 and Python 3. Run `node platforms/desktop/sign.cjs sign stable changes.txt` or replace `stable` with `preview`. Supply a short UTF-8 changelog. The command regenerates the workspace, checks the signing key against the pinned public key and writes `dist/BaseGravity-Workspace-b<build>.bgupdate`. Size limit is 8 MiB. Run `node --test tests/compatibility/desktop-update.test.cjs`.
3. Attach that file to a release tagged `workspace-b<build>`. The matching browser ZIP can share this release. For preview use `workspace-b<build>-preview` and mark the GitHub release as a prerelease. Put the human-readable changelog in the release body. The tag convention also enables detection via Atom.
4. For a new native shell use `desktop-v<version>` or `desktop-v<version>-preview`. Include each available filename in the notes and attach the matching `BaseGravity-Desktop-<version>-macOS-arm64.dmg` or `BaseGravity-Desktop-<version>-Windows-x64-Setup.exe`. Legacy platform ZIP names are still recognized. Record actual platform test coverage and signing status in release notes.

Keep the GitHub prerelease flag, tag suffix and signed workspace channel consistent. The API uses the flag, while Atom uses the tag suffix. A mismatch can make the launcher offer an update and then reject it during verification, even on the preview channel.

### Signing and recovery

Only [the public key](desktop/public-key.json) ships with the launcher. Supply the signing key via `BASEGRAVITY_SIGNING_KEY` or the ignored local signing directory. Back it up separately. Never commit it or add it to a release. `node platforms/desktop/sign.cjs init` is only for a new distribution without an existing key pair. Replacing the public key requires distributing a new trusted shell.

The launcher verifies ECDSA P-256 / SHA-256 via Web Crypto, the requested build, channel, package schema and minimum shell version. Signed code and the model library use separate IndexedDB databases. A staged version is consumed before first execution and becomes current after startup checks. Failed trials return to the last confirmed version. A manual rollback stages the previous version or the embedded one. This mechanism updates web assets only. Clearing the application's website data can remove the local library and update cache.

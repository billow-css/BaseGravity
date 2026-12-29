# BaseGravity for macOS · 0.1.0

[Download the DMG](https://github.com/billow-css/BaseGravity/releases/download/desktop-v0.1.0/BaseGravity-Desktop-0.1.0-macOS-arm64.dmg) for Apple Silicon on macOS 14 or newer. Open the image and drag the app to Applications. The previous [0.0.1 download](https://github.com/billow-css/BaseGravity/releases/tag/desktop-v0.0.1) still uses kernel 1.3.0.

The AppKit window hosts SwiftUI toolbar views and a WKWebView. Work / Explore, shading, view reset, grid, skeleton, colliders, HUD, capture, recording and inspector call the same handlers as the web workspace. The web header collapses after the first state acknowledgement. The toolbar follows the workspace theme and becomes unavailable while a modal editor is open. The application menu includes a manual update check. See [desktop updates](../README.md#desktop-updates).

Build from the repository root with Python 3, Pillow, ds-store and Xcode.

```sh
python3 platforms/macos/build.py
python3 platforms/macos/dmg.py
platforms/dist/BaseGravity.app/Contents/MacOS/BaseGravity --smoke
platforms/dist/BaseGravity.app/Contents/MacOS/BaseGravity --smoke --online
```

The smoke test opens no visible window, uses a temporary website data store, and checks the toolbar bridge, Explore capture and release, WebGL 2, IndexedDB and a synthetic 120-step simulation. It sends relative deltas through the Mac bridge without moving, hiding or disconnecting the real cursor. The optional online check reads public release metadata.

### Local MCP build

For a development app with [BaseGravity MCP](../../README.md#basegravity-mcp-服务), install the root build dependencies and Node.js 22 or newer at `/opt/homebrew/bin/node` or `/usr/local/bin/node`. Run from the repository root.

```sh
npm ci --prefix tools/mcp --ignore-scripts
python3 -B platforms/macos/build.py --mcp
local/mcp-macos/BaseGravity.app/Contents/MacOS/BaseGravity --smoke
```

The optional build embeds a bundled Node service in `local/mcp-macos/BaseGravity.app`. Work starts the service on an available loopback port, shows its address and temporary token, and stops it on disconnect or app exit. The smoke test opens the panel, checks the local endpoint and token, and turns it off. The ordinary build and the published installer do not include this helper.

### Explore mouse capture in local builds

The Mac host keeps the pointer at the viewport center and sends relative motion to the existing Explore controls. Press Esc or tap Option to free the pointer. Click the viewport to resume after switching applications. This change requires a rebuilt Mac app. A workspace update alone cannot add the native event handler to the published 0.1.0 app.

The build verifies the manifest, signs locally and outputs the app, ZIP, read-only DMG and SHA-256 files in `platforms/dist/`. The app uses the existing preview bundle identifier to keep the same website data store. Browser assets are separate. No models are included. The binary is ad-hoc signed, without Developer ID signing or notarization.

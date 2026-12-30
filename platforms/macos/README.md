# BaseGravity Desktop for macOS · 1.0.0

[Download the DMG](https://github.com/billow-css/BaseGravity/releases/download/desktop-v1.0.0/BaseGravity-Desktop-1.0.0-macOS-arm64.dmg) for Apple Silicon on macOS 14 or newer. Quit any older version, open the image and drag BaseGravity to Applications. Desktop 1.0.0 includes BaseGravity 3.0.0, workspace build 51. The binary is ad-hoc signed, without Developer ID signing or notarization.

The AppKit window hosts SwiftUI toolbar views and a WKWebView. Work / Explore, shading, view reset, grid, skeleton, colliders, HUD, capture, recording and inspector call the same handlers as the web workspace. The web header collapses after the first state acknowledgement. The toolbar follows the workspace theme and becomes unavailable while a modal editor is open. The application menu includes a manual update check. See [desktop updates](../README.md#desktop-updates).

Build from the repository root with Python 3, Pillow, ds-store and Xcode.

```sh
python3 platforms/macos/build.py
python3 platforms/macos/dmg.py
dist/BaseGravity.app/Contents/MacOS/BaseGravity --smoke
dist/BaseGravity.app/Contents/MacOS/BaseGravity --smoke --online
```

The smoke test opens no visible window, uses a temporary website data store, and checks the toolbar bridge, Explore capture and release, WebGL 2, IndexedDB and a synthetic 120-step simulation. It sends relative deltas through the Mac bridge without moving, hiding or disconnecting the real cursor. It also checks key repeats, key release, Command shortcuts, composition and text field input with synthetic DOM events. It does not test audible feedback. The optional online check reads public release metadata.

### Local MCP build

For a development app with [BaseGravity MCP](../../docs/api/mcp.md#basegravity-mcp-服务), install the root build dependencies and Node.js 22 or newer at `/opt/homebrew/bin/node` or `/usr/local/bin/node`. Run from the repository root.

```sh
npm ci --prefix packages/mcp --ignore-scripts
python3 -B platforms/macos/build.py --mcp
local/mcp-macos/BaseGravity.app/Contents/MacOS/BaseGravity --smoke
```

The optional build embeds a bundled Node service in `local/mcp-macos/BaseGravity.app`. Work starts the service on an available loopback port, shows its address and temporary token, and stops it on disconnect or app exit. The smoke test opens the panel, checks the local endpoint and token, and turns it off. The ordinary build and the published installer do not include this helper.

<a id="explore-mouse-capture-in-local-builds"></a>

### Explore mouse capture

The Mac host disconnects the pointer from physical movement before centering it and sends relative motion to Explore. While captured, it checks for drift every 50 ms and re-centers only when the pointer moves more than one display point off center on either axis. Press Esc or tap Option to free the pointer. Switching applications or opening a native sheet releases capture and stops the check. Click the viewport to resume. Users of [Desktop 0.1.0](https://github.com/billow-css/BaseGravity/releases/tag/desktop-v0.1.0) need to install Desktop 1.0.0 to get the native handler.

Work and Explore consume printable key repeats while the viewport has focus. During capture the window also handles unclaimed letters, digits and spaces after WebKit has processed the event. Text fields, composition and system shortcuts retain their normal routing.

The build verifies the manifest, signs locally and outputs the app, ZIP, read-only DMG and SHA-256 files in `dist/`. The app uses the existing preview bundle identifier to keep the same website data store. Browser assets are separate. No models are included.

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

The smoke test opens no visible window, uses a temporary website data store, and checks the toolbar bridge, WebGL 2, IndexedDB and a synthetic 120-step simulation. The optional online check reads public release metadata.

The build verifies the manifest, signs locally and outputs the app, ZIP, read-only DMG and SHA-256 files in `platforms/dist/`. The app uses the existing preview bundle identifier to keep the same website data store. Browser assets are separate. No models are included. The binary is ad-hoc signed, without Developer ID signing or notarization.

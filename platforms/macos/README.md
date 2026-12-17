# BaseGravity Preview for macOS · 0.0.1

- Target: Apple Silicon (`arm64`), macOS 14 or later.
- Published preview kernel: 1.3.0. Local development builds use the experimental kernel pinned in [versions.json](../versions.json).
- Runtime: native Swift/AppKit shell and system WKWebView; simulation and rendering reuse the BaseGravity web app.
- Model files are not bundled. The app maintains a separate local asset library from browser editions.

Download the ZIP from the [desktop-v0.0.1 release](https://github.com/billow-css/BaseGravity/releases/tag/desktop-v0.0.1), extract it, and move the app to Applications if desired. The app is ad-hoc signed and not notarized.

Rebuild from the repository root with Python 3, Pillow and Xcode:

    python3 platforms/macos/build.py

The script verifies the embedded kernel binaries and bridge files against `platforms/versions.json`, builds and signs the app, then packages it under ignored `platforms/dist/`. No models are copied into the app.

Preview status: the sandboxed launch check exited with code 134. Normal launch and interactive use of this build remain unverified.

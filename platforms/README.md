# Desktop builds

| Target | Version | Kernel | Package |
| --- | --- | --- | --- |
| macOS Apple Silicon | 0.0.1 | 1.3.0 | [Preview ZIP](https://github.com/billow-css/BaseGravity/releases/download/desktop-v0.0.1/BaseGravity-Desktop-0.0.1-macOS-arm64.zip) |
| Windows x64 | 0.0.1 | 1.3.0 | Reserved; build not available |

Desktop application and embedded kernel versions are independent. The macOS builder checks hashes recorded in [versions.json](versions.json) before packaging. The Windows directory reserves a place for a future native wrapper; no executable is published for it yet. Packages exclude user models. See [macOS build instructions](macos/README.md).

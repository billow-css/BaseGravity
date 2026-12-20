# Desktop builds

## Portable web app

**[Download BaseGravity 2612LTS for Windows and macOS](https://github.com/billow-css/BaseGravity/releases/download/2612LTS/BaseGravity-2612LTS.zip)** · [中文快速开始](../README.md#快速开始)

Extract the ZIP, open `BaseGravity.html` in a recent Edge or Chrome, click the viewport and press **Q** to import your own model. No server, Node.js or additional kernel package is required.

To package a tagged build, run `python3 platforms/portable/build.py 2612LTS` in a Git checkout with that tag. The script reads the runtime and licenses from the tag, verifies the kernel manifest and inlines resources in the original load order. The guide comes from `platforms/portable/guide.txt`. Outputs are `platforms/dist/BaseGravity-2612LTS.zip` and its `.sha256` file. Check the extracted page offline with a fresh browser profile before uploading.

## Native app preview

| Target | Version | Kernel | Package |
| --- | --- | --- | --- |
| macOS Apple Silicon | 0.0.1 | 1.3.0 | [Preview ZIP](https://github.com/billow-css/BaseGravity/releases/download/desktop-v0.0.1/BaseGravity-Desktop-0.0.1-macOS-arm64.zip) |
| Windows x64 | 0.0.1 | 1.3.0 | Reserved; build not available |

Desktop application and embedded kernel versions are independent. The macOS builder checks hashes recorded in [versions.json](versions.json) before packaging. The Windows directory reserves a place for a future native wrapper; no executable is published for it yet. Packages exclude user models. See [macOS build instructions](macos/README.md).

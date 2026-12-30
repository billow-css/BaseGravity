# BaseGravity Desktop for Windows x64 · 1.0.0

[Download the Windows x64 installer](https://github.com/billow-css/BaseGravity/releases/download/desktop-v1.0.0/BaseGravity-Desktop-1.0.0-Windows-x64-Setup.exe) for Windows 10/11. Desktop 1.0.0 includes BaseGravity 3.0.0, workspace build 51. The installer needs internet access if WebView2 is missing.

The Tauri 2 window retains its title bar, workspace and help menus. The HTML toolbar is still available. Tauri native drag interception is disabled to preserve model and texture imports through the browser. The only application commands read fixed repository release endpoints or open the public releases page. See [desktop updates](../README.md#desktop-updates).

## Native build

Maintainers can manually run [Desktop Windows](../../.github/workflows/desktop-windows.yml) on `main`. The Windows Server 2022 job builds the workspace and x64 installer, checks the packaged files, and uploads the ZIP, installer and SHA-256 files as the `desktop-windows-x64` artifact. Publishing the release is a separate step.

Use a Windows x64 developer shell with Rust stable, MSVC build tools, WebView2, Python 3, Pillow and NSIS 3 on PATH. Use a clean checkout and remap local source paths for release builds. Run from the repository root.

```powershell
python platforms/desktop/build.py windows
cargo build --locked --release --manifest-path platforms/windows/Cargo.toml
python platforms/windows/package.py
python platforms/windows/installer.py path/to/MicrosoftEdgeWebview2Setup.exe
```

The packager accepts a different release directory as its first argument. It checks the PE machine type and bundles WebView2Loader.dll if dynamically linked. Keep the DLL next to the executable. ZIP and SHA-256 files go to `dist/`. The installer script compiles `installer.nsi` with a pinned [Microsoft Evergreen bootstrapper](https://go.microsoft.com/fwlink/p/?LinkId=2124703). When Microsoft refreshes the download, verify the new publisher signature and digest before updating the pin. NSIS checks both per-user and machine WebView2 registrations and runs the bootstrapper if needed. It creates a per-user Start menu shortcut and uninstall entry. Uninstall removes the installed files and leaves the asset library intact.

## Verification status

The installer is unsigned. Interactive setup, launch, menu commands, WebView2 input, file handling, updates and removal still require testing on Windows 10 and 11.

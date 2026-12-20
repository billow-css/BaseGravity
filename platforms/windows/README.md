# BaseGravity for Windows x64 · 0.1.0

[Windows x64 installer](https://github.com/billow-css/BaseGravity/releases/download/desktop-v0.1.0/BaseGravity-Desktop-0.1.0-Windows-x64-Setup.exe) for Windows 10/11, built with Tauri 2 and WebView2. Windows retains its title bar, workspace and help menus. The HTML toolbar is still available. Tauri native drag interception is disabled to preserve model and texture imports through the browser. The only application commands read fixed repository release endpoints or open the public releases page. See [desktop updates](../README.md#desktop-updates).

## Native build

Use a Windows x64 developer shell with Rust stable, MSVC build tools, WebView2, Python 3, Pillow and NSIS 3 on PATH. Use a clean checkout and remap local source paths for release builds. Run from the repository root.

```powershell
python platforms/desktop/build.py windows
cargo build --locked --release --manifest-path platforms/windows/Cargo.toml
python platforms/windows/package.py
python platforms/windows/installer.py path/to/MicrosoftEdgeWebview2Setup.exe
```

The packager accepts a different release directory as its first argument. It checks the PE machine type and bundles WebView2Loader.dll if dynamically linked. Keep the DLL next to the executable. ZIP and SHA-256 files go to `platforms/dist/`. The installer script compiles `installer.nsi` with a pinned [Microsoft Evergreen bootstrapper](https://go.microsoft.com/fwlink/p/?LinkId=2124703). When Microsoft refreshes the download, verify the new publisher signature and digest before updating the pin. NSIS checks both per-user and machine WebView2 registrations and runs the bootstrapper if needed. It creates a per-user Start menu shortcut and uninstall entry. Uninstall removes the installed files and leaves the asset library intact.

## Verification status

This installer uses a cross-compiled Windows x64 application, Rust and LLVM-MinGW on Apple Silicon. The NSIS archive passed an integrity test, and the extracted app, loader and bootstrapper matched the inputs. The shared web page was tested in isolated Edge on macOS. Windows setup, launch, menu, WebView2, file handling and removal still require Windows testing. The installer is unsigned.

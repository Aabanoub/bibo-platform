# Evolve for Windows (Tauri v2)

Native Windows companion wrapping the live Evolve workspace (`https://bibo-platform.vercel.app`) with full desktop focus superpowers:

- **PC App Blocker**: Terminates distracting apps automatically during active Study Mode (customizable block list + allow list; system-critical Windows processes are always protected).
- **Website Blocker (Hosts Shield)**: Blocks distracting websites during Study Lockdown and optionally blocks adult websites permanently in Reset Mode (requires running Evolve as Administrator for `hosts` edits).
- **Always-on-Top Floating Mini Timer**: Compact corner timer widget synced in real time with the main window.
- **System Tray + Background Guard**: Closing the window hides Evolve to the tray so Study Lockdown keeps running.
- **Single-Instance & Launch at Startup**: Clean desktop behavior with native Windows toast notifications.
- **Zero-Reinstall Web Updates**: Because the UI loads live from Vercel, every web feature ships immediately without reinstalling the `.exe`.

## Automated Builds
GitHub Actions (`.github/workflows/windows-desktop.yml`) builds both:
- `Evolve-Windows-Setup.exe` (NSIS installer)
- `Evolve-Windows.msi` (MSI installer)

and publishes them to the **`latest-windows`** GitHub Release on every push touching `desktop/**`.

## Local Development (requires Rust + MSVC Build Tools)
```powershell
cd desktop
npx @tauri-apps/cli@2 icon ..\public\icon.png
npx @tauri-apps/cli@2 build
```

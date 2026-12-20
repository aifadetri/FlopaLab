# Technical notes

## Static hosting

Run `npm ci` and `npm run build`, then serve `dist/` over HTTPS. The launcher is `launch.html`. Serve `.wasm` as `application/wasm` and send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` for cross-origin isolation. The bundled service worker handles isolation on static hosts such as GitHub Pages.

The local Node server listens on `127.0.0.1:8093`. Set `PORT` to change the port. For deployment behind a container proxy, set `FLIPPER_BIND=0.0.0.0`. The guest uses the Wisp relay in [lab-config.js](../dist/lab-config.js) for internet; set your own WSS endpoint when self-hosting. Local uploads and isolated test networks work with the WAN unplugged.

## Local display runtime

Both profiles stage [FlipCTL build 24](../scripts/flipctl-24.json) in the guest under `/run/flopalab-ui`. The worker checks the archive SHA-256, binds its executable and panel image over the base image for the current boot, and starts the remote stream. The ARM64 executable SHA-256 is `e71048f42c55963a38f2db53c0f06e6daf217872cdfa6a30355be527ff2ff7ba`. To reproduce the browser archive, verify the upstream overlay against the manifest and run `zstd -dc flipctl-overlay.tar.zst | gzip -n -6 >dist/assets/flipctl-24.tar.gz`.

The [profile adapter](../scripts/guest/flipctl-profile.c) provides the Btrfs root label used by FlipCTL to select its idle scene. It applies to FlipCTL alone. Rebuild with Clang and LLD via `clang --target=aarch64-linux-gnu -Os -fPIC -nostdlib -shared -fuse-ld=lld scripts/guest/flipctl-profile.c -o dist/guest/flipctl-profile.so`. Update the worker checksum when changing either artifact. Virtual power-supply events refresh the gauge. Package temperatures are simulated at 38 °C on battery and 41 °C on external power.

The MCU tab runs the upstream parallax scene, layer tables and bitmap font renderer from [0.2.0](https://github.com/flipperdevices/flipperone-mcu-firmware/tree/141d3bfa1bdf69150d01b4b904963a5d3df191d4). To regenerate the included WASM and PNG assets, put Clang with a wasm32 target and wasm-ld on PATH, then run `node scripts/mcu/build.mjs /path/to/flipperone-mcu-firmware` against that checkout. The browser implements the startup layouts, battery, three simplified menus and animation controls. The scene speed follows virtual charging and the arrow keys. Checks marked SIM are illustrative. No RP2350 instruction emulation, flashing, or real board diagnostics are performed.

## Applications and disks

The standard profiles support panel-compatible ARM64 AppImages and Flipper scripts (`.fap.py`, `.fap.js`, `.fap.lua`, `.fap.sh`) up to 128 MiB. Scripts need a compatible runtime. Imported apps go in `/home/user/Apps/Local`. The guest exposes routes through `ip` and access points through `nmcli`. FlopaLab verifies the original Wi-Fi Scanner AppImage against the catalog SHA-256. **Kernel Wi-Fi** uses Linux mac80211_hwsim and hostapd access points in guest network namespaces so the scanner reads actual guest `nl80211` results. You can select it before boot. **Legacy simulation** uses a guest-side [adapter](../scripts/guest/virtual-wifi.c) for scan results and remains the public default. The Scanner demo selects Kernel Wi-Fi automatically.

Browser disks use OPFS. The handheld and KDE profiles have separate defaults. Use the Library to create and name copies. Export a disk with **Download copy** and use **Restore copy** to import it as a separate disk.

## Scenario format

A share link carries a versioned scenario definition in the URL fragment. GitHub Pages serves the same static app for these links. The runner checks the guest and emulator build fingerprint and starts a temporary copy-on-write disk from the bundled image. The topology captures lab networks, test clients and supported hardware settings. Replay uses a test credential for protected access points. The built-in Scanner demo also opens the app and runs its Scan Again menu action with virtual buttons.

The browser downloads the report ZIP locally. It includes the share URL, a JSON scenario, logs and panel snapshots. Review report contents before sharing.

## Firmware workbench

The separate ARM64 workbench supports official Flipper OS 2505, 2506 and 2507 images, as well as compatible custom kernels and initramfs files. The default diagnostic boot uses the 2507 kernel with BusyBox. The full boot mounts the image's root filesystem and can launch FlipCTL. Use stock systemd mode to test the official boot sequence. Imports are unpacked in browser storage, and the source image remains on your computer. This workbench is experimental.

For boot helpers, upstream source and package hashes, see the [firmware boot kit](../scripts/firmware/boot-kit/README.md) and [firmware source notices](../dist/firmware/RAMFS-SOURCES.txt).

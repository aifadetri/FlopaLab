# Technical notes

## Static hosting

Run `npm ci` and `npm run build`, then serve `dist/` over HTTPS. The launcher is `launch.html`. Serve `.wasm` as `application/wasm` and send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` for cross-origin isolation. The bundled service worker handles isolation on static hosts such as GitHub Pages.

The local Node server listens on `127.0.0.1:8093`. Set `PORT` to change the port. For deployment behind a container proxy, set `FLIPPER_BIND=0.0.0.0`. The guest uses the Wisp relay in [lab-config.js](../dist/lab-config.js) for internet; set your own WSS endpoint when self-hosting. Local uploads and isolated test networks work with the WAN unplugged.

## Applications and disks

The standard profiles support panel-compatible ARM64 AppImages and Flipper scripts (`.fap.py`, `.fap.js`, `.fap.lua`, `.fap.sh`) up to 128 MiB. Scripts need a compatible runtime. Imported apps go in `/home/user/Apps/Local`. The network simulator exposes routes through `ip` and virtual access points through `nmcli`. FlopaLab verifies the original Wi-Fi Scanner AppImage against the catalog SHA-256. A guest-side [adapter](../scripts/guest/virtual-wifi.c) supplies synthetic `nl80211` scan results to that application.

Browser disks use OPFS. The handheld and KDE profiles have separate defaults. Use the Library to create and name copies. Export a disk with **Download copy** and use **Restore copy** to import it as a separate disk.

## Firmware workbench

The separate ARM64 workbench supports official Flipper OS 2505, 2506 and 2507 images, as well as compatible custom kernels and initramfs files. The default diagnostic boot uses the 2507 kernel with BusyBox. The full boot mounts the image's root filesystem and can launch FlipCTL. Use stock systemd mode to test the official boot sequence. Imports are unpacked in browser storage, and the source image remains on your computer. This workbench is experimental.

For boot helpers, upstream source and package hashes, see the [firmware boot kit](../scripts/firmware/boot-kit/README.md) and [firmware source notices](../dist/firmware/RAMFS-SOURCES.txt).

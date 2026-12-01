<div align="center">

# FlopaLab

**Flipper One in the browser. Built by [@aifadetri](https://github.com/aifadetri).**

Run the handheld interface, add a KDE screen, and test ARM64 apps in a persistent Linux workspace.

[**Launch FlopaLab**](https://aifadetri.github.io/FlopaLab/launch.html) · [Run locally](#run-locally) · [Explore the lab](#explore-the-lab)

</div>

[![FlopaLab's pixel-art launcher showing handheld and KDE profiles](docs/screenshots/launcher.webp)](https://aifadetri.github.io/FlopaLab/launch.html)

## Explore the lab

| Handheld | Handheld + KDE |
| --- | --- |
| [![FlipCTL displaying virtual Wi-Fi networks alongside the FlopaLab workspace](docs/screenshots/handheld.webp)](docs/screenshots/handheld.webp) | [![Flipper One and a KDE Plasma desktop running side by side](docs/screenshots/kde.webp)](docs/screenshots/kde.webp) |
| Explore FlipCTL on the handheld display and use the on-screen buttons or your keyboard. | Work across the handheld and a KDE Plasma desktop in the same Linux guest. |

- **Test apps.** Drop an ARM64 AppImage or Flipper script into the browser, then launch it from the Library. **Try Hello World** runs a bundled example.
- **Keep sessions.** Name, clone, export and restore virtual disks. The Explorer opens guest folders and transfers files. The collapsible terminal gives you a Linux shell.
- **Build a network.** Save up to 24 isolated test networks per disk. Connect one network each over virtual Wi-Fi, ETH1 and USB Ethernet. Each network has an HTTP fixture for testing. The bundled official Wi-Fi Scanner lists the lab's access points and their simulated signal and security.
- **Try the ports.** Toggle Ethernet, battery and USB-C charging. In the KDE profile, switch the virtual external display between HDMI and USB-C.

## What's running

| Component | Build |
| --- | --- |
| FlipCTL | ospack **862** · commit [`a8efa4a`](https://github.com/flipperdevices/flipctl-slint/commit/a8efa4a2ab1607baaf0c097d92298a5f65e96ddf) |
| Guest | Debian **13** on ARM64 · Linux **`7.3.4+`** with [unkernel](https://github.com/pithings/unkernel) |
| External desktop | KDE Plasma **6.3** · [noVNC](https://github.com/novnc/noVNC) |

The lab models Wi-Fi discovery and association. Over-the-air 802.11 capture and physical interfaces require hardware. The [firmware workbench](https://aifadetri.github.io/FlopaLab/firmware.html) uses a separate ARM64 runtime for importing official images.

## Run locally

Use a desktop browser with WebAssembly JSPI, such as Chrome or Edge.

```sh
git clone https://github.com/aifadetri/FlopaLab.git
cd FlopaLab
npm ci
npm run build
npm start
```

Open the [local launcher](http://127.0.0.1:8093/launch.html). The first boot fetches the image chunks it needs. Each profile saves its disk in browser storage. Use **Power off** to flush changes before leaving, and **Download copy** to move a disk between browsers or origins.

Self-hosting details, image sources and the virtual Wi-Fi adapter are in the [technical notes](docs/technical-notes.md).

## Credits

FlopaLab is an independent community project by [@aifadetri](https://github.com/aifadetri). The included components keep their upstream licenses. See the [project license](LICENSE), [guest build manifest](scripts/flipper-rootfs-manifest.json), and [upstream acknowledgements](dist/about.html#credits).

<div align="center">

# FlopaLab

**Flipper One in the browser. Built by [@aifadetri](https://github.com/aifadetri).**

Run the handheld interface, add a KDE screen, and test ARM64 apps in a persistent Linux workspace.

[**Launch FlopaLab**](https://aifadetri.github.io/FlopaLab/launch.html) · [Run locally](#run-locally) · [Explore the lab](#explore-the-lab) · [Share scenarios](#share-scenarios-and-bug-reports)

</div>

[![FlopaLab's pixel-art launcher showing handheld and KDE profiles](docs/screenshots/launcher.webp)](https://aifadetri.github.io/FlopaLab/launch.html)

## What’s new · December 20, 2026

FlipCTL build 24 brings animated home screens to Basic and KDE, animated menu icons, and live battery updates. [Open the MCU display](https://aifadetri.github.io/FlopaLab/?view=mcu) to see the animated scene from firmware 0.2.0. Select **Device** to return to your running Linux session.

## Explore the lab

| Handheld | Handheld + KDE |
| --- | --- |
| [![FlipCTL displaying virtual Wi-Fi networks alongside the FlopaLab workspace](docs/screenshots/handheld.webp)](docs/screenshots/handheld.webp) | [![Flipper One and a KDE Plasma desktop running side by side](docs/screenshots/kde.webp)](docs/screenshots/kde.webp) |
| Explore FlipCTL on the handheld display and use the on-screen buttons or your keyboard. | Work across the handheld and a KDE Plasma desktop in the same Linux guest. |

- **Test apps.** Drop an ARM64 AppImage or Flipper script into the browser, then launch it from the Library. **Try Hello World** runs a bundled example.
- **Keep sessions.** Name, clone, export and restore virtual disks. The Explorer opens guest folders and transfers files. The collapsible terminal gives you a Linux shell.
- **Build a network.** Open **Network Lab** to arrange virtual access points and wired segments, then connect a network over Wi-Fi, ETH1 or USB Ethernet. Kernel Wi-Fi supports 2.4 and 5 GHz test access points and virtual clients with HTTP, ICMP and UDP traffic. The official Wi-Fi Scanner reads the guest kernel’s scan results in this mode.
- **Try the ports.** Toggle Ethernet, battery and USB-C charging and see their status on the handheld LEDs. Configure the virtual 5G/LTE modem. In the KDE profile, switch the virtual external display between HDMI and USB-C.

## Share scenarios and bug reports

1. Launch **Flipper** or **Flipper + KDE** and open **Network Lab**.
2. Set up the lab topology and click **Share scenario → Copy link**. The link carries the emulator profile, the current build, and the lab topology. Protected networks use a test password when replayed.
3. Open the link in a new tab and click **Run scenario**. The replay starts on a clean temporary disk. Apps and files on your personal disk stay in your regular session.
4. Click **Export bug report** after reproducing the behavior. The ZIP contains a Markdown report, the scenario definition, build information, FlipCTL and network logs, and available panel PNGs.

[**Open the Wi-Fi Scanner demo**](https://aifadetri.github.io/FlopaLab/#scenario=eyJ2ZXJzaW9uIjoxLCJidWlsZCI6ImY4ZWU3ZWIxZTYzZjk1N2IiLCJraW5kIjoic2Nhbm5lci1yZWZyZXNoIiwicHJvZmlsZSI6ImZsaXBwZXIiLCJlbmdpbmUiOiJrZXJuZWwiLCJoYXJkd2FyZSI6eyJldGhlcm5ldCI6dHJ1ZSwid2lmaSI6Im9mZiIsInBlZXIiOiJvZmYiLCJjaGFyZ2luZyI6ZmFsc2UsImJhdHRlcnkiOjc1LCJkaXNwbGF5Ijoib2ZmIn0sIm5ldHdvcmtzIjpbeyJuYW1lIjoiRmxvcGEgRGVtbyAyNCIsInBvcnQiOiJ3aWZpIiwic2VjdXJpdHkiOiJvcGVuIiwiY2hhbm5lbCI6Niwic3RhbmRhcmQiOiJuIiwiYXR0YWNoZWQiOmZhbHNlLCJjbGllbnRzIjpbXX0seyJuYW1lIjoiRmxvcGEgRGVtbyA1IiwicG9ydCI6IndpZmkiLCJzZWN1cml0eSI6InBhc3N3b3JkIiwiY2hhbm5lbCI6NDQsInN0YW5kYXJkIjoiYWMiLCJhdHRhY2hlZCI6ZmFsc2UsImNsaWVudHMiOltdfV19) and click **Run scenario**. The original Scanner first sees **Flopa Demo 24**, an open 2.4 GHz access point on channel 6. The runner adds **Flopa Demo 5**, a WPA2 access point on channel 44, then selects **Actions → Scan Again** on the handheld. It checks the kernel results and includes before and after frames in the report. You can also generate a fresh demo link with **Wi-Fi Scanner demo** on the emulator page.

| Before adding the 5 GHz access point | After Scan Again |
| --- | --- |
| ![Wi-Fi Scanner showing Flopa Demo 24](docs/screenshots/scanner-before.png) | ![Wi-Fi Scanner showing Flopa Demo 24 and Flopa Demo 5](docs/screenshots/scanner-after.png) |

## What's running

| Component | Build |
| --- | --- |
| FlipCTL | ARM64 build [**24**](scripts/flipctl-24.json) · commit [`ceb82ca`](https://github.com/flipperdevices/flipctl/commit/ceb82ca910dfde87e036ad14f31a4ff5ef318909) |
| MCU display | [0.2.0](https://github.com/flipperdevices/flipperone-mcu-firmware/releases/tag/0.2.0) · WebAssembly scene renderer with simulated controls and boot screens |
| Guest | Debian **13** on ARM64 · Linux **`7.3.4+`** with [unkernel](https://github.com/pithings/unkernel) |
| External desktop | KDE Plasma **6.3** · [noVNC](https://github.com/novnc/noVNC) |

Choose **MCU** to see the low-power home screen, even before starting Linux. When Linux is running, **Device** returns to the current session. Hold the left or right arrow to swim. **X**, **C** and **V** open the simulated Help, Power and Settings panels. The regular handheld profile uses the Basic home screen and KDE uses the Desktop home screen.

Kernel Wi-Fi runs on Linux mac80211_hwsim. The 5G/LTE modem models connectivity and signal status. Physical radio behavior and real hardware ports require a device. The [firmware workbench](https://aifadetri.github.io/FlopaLab/firmware.html) uses a separate ARM64 runtime for importing official images.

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

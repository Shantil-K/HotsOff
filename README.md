# HotsOff

> Patch-based ad-block layer for the stock Hotstar app on rooted LG webOS TVs.
> Built on [OffCore](https://github.com/Shantil-K/OffCore), a fork of [AmazOff](https://github.com/azoffshowy/AmazOff).

![Screenshot](./Screenshot.png?raw=true)

## Overview

**HotsOff** is an IPK application for **rooted LG webOS TVs**. It patches the
installed Hotstar app:

- Remove live / match ads (requests the clean, non ad-stitched SSAI stream)
- Remove VOD pre-rolls, mid-rolls and the ads shown under the player when paused
- Remove the "Upgrade" / "Subscribe" button next to the Hotstar logo and subscription nudges
- Remove display / banner ad widgets on the home feed
- Suppress third-party telemetry (Coralogix, Google Tag Manager, Moat, Firebase logging)

Because the stock app itself is patched, every launch path, including deep links
and the launcher tile, opens the ad-free version.

HotsOff requires **[Homebrew Channel](https://www.webosbrew.org/)** to be present and functional.

## How it works

The Hotstar webOS app is a thin launcher for `livingroom.hotstar.com`. HotsOff
places a WebAppManager user script (`webOSUserScripts/userScript.js`) in the
installed Hotstar app folder. It runs inside the Hotstar web app and rewrites
its network traffic. See [development/NOTES.md](development/NOTES.md).

## Status

- **Development stage:** early / experimental
- **Tested on:** LG C2, webOS 25 (webOS 10.3.1, rooted)
- **Hotstar app:** 2.3.4 (store package 3.0.2), web bundle 26.10.16.0

## Requirements

- Rooted LG webOS TV
- [Homebrew Channel](https://www.webosbrew.org/)
- Stock Hotstar app installed

## Installation

> **Upgrading from 0.3.0 or older:** the app id changed from `com.hotsoff.patcher` to
> `io.github.shantil-k.hotsoff`, so the new version installs as a separate app. Open the new
> HotsOff once (it takes over the Autostart entry), then uninstall the old one.

Install the `.ipk` using **[Device Manager for webOS](https://github.com/webosbrew/dev-manager-desktop)**.

## Usage

1. Launch **HotsOff**
2. Press **Start Service** (installs the patch and closes Hotstar if it was running)
3. **Recommended:** enable **Autostart** – the patch is re-applied at every boot. Autostart runs
   only at boot: after a Hotstar update, reboot the TV or press **Start Service** again
4. **Launch Hotstar**

Notes:
- A **"HotsOff loaded"** toast confirms the patch when Hotstar starts.
- **Stop Service** removes the user script and the hosts entries again. With **Autostart** on, the
  patch comes back at the next boot: turn Autostart off too to keep it removed.
- Problems? Check the **Details** page log.

## Building

HotsOff is a service on top of [OffCore](https://github.com/Shantil-K/OffCore) (git submodule in `core/`).
The Hotstar specific part is `userscript/rules.js`, `service.json`, `hosts.block` and `theme.css`.

```
git clone --recurse-submodules https://github.com/Shantil-K/HotsOff
cd HotsOff
node tests/rules.test.js
npm install -g @webos-tools/cli
node core/build/build.js            # -> dist/io.github.shantil-k.hotsoff_<version>_all.ipk + manifest
```

GitHub Actions builds the IPK on every push and pull request (download it from the
run's artifacts). Pushing a tag like `v0.3.0` that matches the version in `service.json`
publishes a GitHub release with the IPK attached.

## License

HotsOff is licensed under the **GNU General Public License v3.0**, see [LICENSE](LICENSE).

## Credits & third-party licenses

- HotsOff is built on [OffCore](https://github.com/Shantil-K/OffCore), which is derived from
  [AmazOff](https://github.com/azoffshowy/AmazOff) by azoffshowy (MIT; the notice is kept in OffCore).
  Third-party UI libraries (js-spatial-navigation, MPL 2.0; webOSTVjs, Apache 2.0) are listed there.
- The ad-removal approach was informed by the Morphe Hotstar patches (GPL-3.0) by chiggi /
  Paresh-Maheshwari. No code is copied from them; HotsOff is not affiliated with Morphe.
- HotsOff is not affiliated with Hotstar. Hotstar is a trademark of its owner.

# Tornyx for Fire TV with Vega OS

Some newer Fire TV devices, such as the Fire TV Stick 4K Select, run Amazon's
**Vega OS** in place of Android-based Fire OS. They can't install Android
apps, so the Tornyx Android app won't run on them. This folder is the Vega OS
version.

It's a full-screen web view of the Tornyx TV screen: `src/App.tsx` opens the
TV launcher at **https://tornyx.org/tv/**. The launcher asks once for your
Tornyx server's address, then shows `<server>/tv.html`, the same screen as the
Fire OS / Android TV app. The server needs Tornyx 1.7.3 or later.

> **Try it without building anything.** If your Vega Fire TV has a web browser
> (Amazon Silk), open `tornyx.org/tv` in it. It's the same screen. The app
> only saves you opening the browser.

## Why it isn't on the Releases page

Vega apps are built with **Amazon's Vega SDK**. It only comes from Amazon's
developer site, it needs an Amazon developer account, and it installs on a Mac
or on Ubuntu. GitHub Actions can't download it, so this app is built on your
own computer.

## Build and install

1. **Get the SDK.** Sign in at developer.amazon.com with a free developer
   account, open the Vega (Fire TV) developer docs, and install the **Vega SDK**
   (with the Vega Studio extension for VS Code, if you like) on a Mac or Ubuntu
   machine.
2. **Make a project.** Use the SDK to create a new app from its basic
   (Hello World) template, named `tornyx`. Then, inside the project:
   ```bash
   npm install @amazon-devices/webview
   ```
3. **Use Tornyx's code.** Copy this folder's `src/App.tsx` over the template's
   `src/App.tsx`. Keep the template's `index.js`, `package.json` and
   `manifest.toml`; they're made for your SDK version.
4. **Edit `manifest.toml`.**
   - Set the title to `Tornyx Weather`.
   - Give it an id of your own, for example `org.tornyx.tv`.
   - Make sure it asks for internet access. Templates that load web pages
     already do; the SDK's WebView docs list the exact line.
   - For the icon and banner, use `assets/icon-512.png` and `assets/banner.png`
     (320 × 180).
5. **Turn on developer mode on the Fire TV.** Settings → My Fire TV → About →
   select the device name **7 times**. Then Settings → My Fire TV → Developer
   options → turn on **ADB debugging**.
6. **Build and install** with the SDK's build and install commands (Vega
   Studio has buttons for both), pointing it at your Fire TV's IP address
   (Settings → My Fire TV → About → Network). The SDK's "Run your first app"
   page has the exact commands for your SDK version.

## Using it

- On first run, type your Tornyx server's address, for example
  `http://192.168.1.20:8082`, or your public `https://` address.
- **OK** opens the menu: the right-hand panel (Automatic, Webcam, Radar,
  24-hour chart, or all in turn) and **Change the server**.
- **Back** closes the menu. **Home** leaves the app.

## Notes

- **Not tested on a real Vega device.** It was written against the public
  `@amazon-devices/webview` package. Your SDK version may name things slightly
  differently; follow its WebView sample if a prop is rejected.
- **No screensaver.** Fire TV doesn't let apps replace its screensaver.
- **Amazon Appstore.** Publishing there (free) would let the app install
  without developer mode. That's a separate step for later.

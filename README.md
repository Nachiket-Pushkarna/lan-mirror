# LAN Mirror

The application code, tests, and Windows packaging scripts are in [source](source/). See the [source README](source/README.md) for build instructions.

Mirror an iPhone to a Windows 11 x64 PC over the local network. LAN Mirror uses iPhone Screen Mirroring, a Windows Direct3D video window, and optional Bluetooth mouse, keyboard, and one-finger touchscreen control. It requires no iPhone app or user account.

## Use the Windows release

1. Extract the entire release ZIP. Double-click **Start LAN Mirror.cmd**. On first run, the launcher downloads a verified MSYS2 archive and installs signed GStreamer packages. Leave the setup console open. Subsequent sessions can run without internet access. The launcher opens the setup window in Edge app mode. If Edge is unavailable, open the local address printed in the console.
2. Put the PC and iPhone on the same trusted Wi-Fi or local network. Choose **Start AirPlay** in the setup window. If Windows Firewall prompts, allow the receiver on the trusted private network. [Windows Firewall app permissions](https://support.microsoft.com/en-us/windows/risks-of-allowing-apps-through-windows-defender-firewall-6545591b-b04e-4b45-aeac-3fddde4d0f2b)
3. On the iPhone, open **Control Center → Screen Mirroring → LAN Mirror AirPlay**. If asked, enter the PIN shown on Windows. The video opens in a separate Windows window. You can switch iPhone apps and leave the setup window open in the background. Choose **End session** to disconnect. [Apple’s Screen Mirroring guide](https://support.apple.com/en-us/102661)

The receiver uses Direct3D 12 and requests up to 1920×1080 at 60 fps while preserving the phone’s aspect ratio. The delivered frame rate and resolution vary with the iPhone, connection, and decoding hardware. The receiver displays decoded frames as soon as possible using UxPlay’s low-latency setting. [UxPlay usage](https://github.com/FDH2/UxPlay#usage)

### Bluetooth control

1. Once the iPhone picture is visible, select **Set up Bluetooth control** on Windows.
2. On the iPhone, open **Settings → Accessibility → Touch → AssistiveTouch** and turn it on. Under **Devices → Bluetooth Devices**, pair the laptop named in the setup window. Accept the pairing prompts. [Apple’s pointer setup guide](https://support.apple.com/en-us/111775)
3. On Windows, confirm the device with **Use paired iPhone**. Click or drag inside the mirrored picture, type while the mirror has focus, or tap and swipe with one finger on a touchscreen. **F7** and **F8** send horizontal page swipes. Switch to another Windows window to type on the PC.

Bluetooth control requires a Windows adapter and driver that support the Bluetooth LE peripheral role. AirPlay itself works over Wi-Fi or Ethernet. iOS handles input through its AssistiveTouch pointer, so multitouch and some gestures behave differently from direct iPhone touch. If the iPhone shows a focus outline around individual icons, check **Settings → Accessibility → Keyboards & Typing → Full Keyboard Access**. Leave **AssistiveTouch** enabled for pointer control. [Microsoft’s Bluetooth adapter documentation](https://learn.microsoft.com/en-us/uwp/api/windows.devices.bluetooth.bluetoothadapter.isperipheralrolesupported) · [Apple’s keyboard accessibility guide](https://support.apple.com/en-us/guide/iphone/ipha4375873f/ios)

### Optional QR pairing

Use **Start LAN Mirror with QR.cmd** if you want the iPhone camera to start the receiver. This mode uses an HTTPS page on the PC’s local IP. The launcher prints the location of **Lan Mirror iPhone Setup.mobileconfig**. For the first scan, transfer only that public certificate profile to your iPhone through a method you already trust. Install it in **Settings → Profile Downloaded** and enable trust for the **Lan Mirror Local Root** in **General → About → Certificate Trust Settings**. [Apple’s profile installation instructions](https://support.apple.com/en-us/102400) · [Apple’s certificate trust instructions](https://support.apple.com/en-us/102390)

Scan the QR code, open the link, and select the receiver in **Control Center → Screen Mirroring**. The QR code expires after three minutes and can be used once. Use **New QR code** to replace it. If the phone cannot open the link, verify the Windows IP and allow TCP 8443 from the local subnet only, on a trusted network. The main **Start LAN Mirror.cmd** launcher uses Control Center directly, so QR setup and its certificate are optional. [Windows Firewall rule documentation](https://learn.microsoft.com/powershell/module/netsecurity/new-netfirewallrule#example-2-allow-inbound-local-subnet-traffic-for-an-application)

## Build a release

The build machine needs Node.js 22 x64, Git, .NET 10 SDK, and the UCRT64 UxPlay development checkout and tools under **%LOCALAPPDATA%\UxPlay**. See the upstream [UxPlay Windows build instructions](https://github.com/FDH2/UxPlay#building-uxplay-on-microsoft-windows-using-msys2-with-the-mingw-64-compiler). The build script pins the renderer source and builds an x64 executable without adapting it to the build machine’s CPU.

From the source folder, run the checks and build the kit.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd test
npm.cmd run test:browser
npm.cmd audit
powershell.exe -NoProfile -File .\windows\release\build.ps1
```

The build produces a Windows ZIP and SHA-256 checksum in **dist**. The ZIP contains the launcher, Node.js, the AirPlay renderer, the Bluetooth helper, and the corresponding modified UxPlay source and notices. First-run setup obtains the Windows media runtime from MSYS2. The archive excludes local certificates, pairing data, logs, development tools, and user files. [UxPlay source and license](https://github.com/FDH2/UxPlay) · [GStreamer Windows deployment](https://gstreamer.freedesktop.org/documentation/deploying/windows.html)

For a public release, publish the ZIP and checksum together as release assets, for example on GitHub Releases. Users download and run the program on their own PCs. Mirroring traffic stays on their local network. The kit uses scripts and is unsigned. Verify the release on a separate Windows PC before wide distribution.

## Run from source and learn the flow

Run the native [renderer build](windows/renderer/build.ps1) and [Bluetooth helper build](windows/input/build.ps1), then start the app from PowerShell.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd start -- --no-qr
```

Open [the setup page](http://127.0.0.1:8080/). To develop the QR path, run **npm.cmd start -- --host 192.168.1.42** with your own LAN address. QR mode needs OpenSSL from Git for Windows or the **LAN_MIRROR_OPENSSL** environment variable.

1. [server.js](src/server/server.js) serves the Windows setup page on loopback. QR mode adds a local HTTPS listener, and [tls.js](src/server/tls.js) creates the machine’s local certificate.
2. [signaling.js](src/server/signaling.js) starts and owns one receiver for the local viewer. A QR scan can redeem a short-lived token to start that same receiver.
3. [airplay.js](src/server/airplay.js) starts UxPlay. AirPlay carries the video to Direct3D. The QR page carries setup messages.
4. The [Windows renderer](windows/renderer/lan_mirror_navigation.h) reports local window input to [renderer-input.js](src/server/renderer-input.js). The [Bluetooth helper](windows/input/Program.cs) sends encrypted input reports to the iPhone selected by the user.

For a physical test, start the Windows release and mirror Clock. Start Stopwatch, switch to another app, and confirm the mirror follows. Pair Bluetooth, click an app, swipe between Home Screen pages, and type into an empty field. Switch to a Windows app and confirm keystrokes stay on the PC. Test the QR flow separately on a phone with its own trusted profile.

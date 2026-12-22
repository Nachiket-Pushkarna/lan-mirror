# Project instructions

- Keep the implementation professional, readable, and maintainable. Use descriptive names and straightforward control flow. Keep AirPlay receiver management, input, signaling, pairing, and local HTTPS setup in their respective modules.
- Keep shared settings and protocol constants in focused modules. Keep state close to its owner. Use separate folders for distinct responsibilities.
- Preserve AirPlay-only mirroring, optional QR pairing, local network operation, and low-latency video. The app requires no user account or sign-in.
- Use established libraries and OS APIs for AirPlay rendering, Bluetooth, TLS, WebSockets, and QR codes. Pin JavaScript dependencies through the lockfile. Review dependency advisories and avoid remote assets, telemetry, and unnecessary permissions.
- Treat pairing tokens, private keys, and media as sensitive. Keep secrets outside the served files and out of logs and source control. Validate untrusted messages, limit requests, and test access controls.
- Run `npm test` and `npm audit` after relevant changes. Report the checks performed and any remaining limitations. A passing audit covers known dependency advisories.
- Keep the README suitable for a learner. Explain the implementation in small steps, identify the files involved, and document a physical iPhone test.

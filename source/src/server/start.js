import { readOptions } from "./config.js";
import { startServer } from "./server.js";
import { prepareTls } from "./tls.js";
import { openWindowsViewer } from "./windows-viewer.js";

try {
  const options = readOptions(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: npm start -- [--no-qr] [--host <LAN IPv4>] [--viewer-port 8080] [--phone-port 8443]");
  } else {
    const tls = options.qr ? prepareTls(options.phoneHost) : undefined;
    const server = await startServer({ ...options, tls });
    console.log(`\nOpen the viewer on Windows\n  ${server.viewerOrigin}`);
    if (tls) {
      console.log(`\nFor first-time QR setup, transfer and install this certificate profile\n  ${tls.profilePath}`);
      console.log(`SHA-256 fingerprint\n  ${tls.fingerprint}\n`);
    }
    console.log("Press Ctrl+C to stop.");
    if (options.openViewer) openWindowsViewer(server.viewerOrigin);
    process.once("SIGINT", () => void server.close());
    process.once("SIGTERM", () => void server.close());
  }
} catch (error) {
  console.error(error.message);
  if (error.code === "EADDRINUSE") console.error("Stop the existing server or choose different ports.");
  process.exitCode = 1;
}

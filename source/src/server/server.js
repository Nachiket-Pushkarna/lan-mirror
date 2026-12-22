import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { servePages } from "./pages.js";
import { attachSignaling } from "./signaling.js";
import { createAirPlayReceiver } from "./airplay.js";
import { createBluetoothController } from "./bluetooth.js";

const HTTP_OPTIONS = { requestTimeout: 10_000, headersTimeout: 8_000, keepAliveTimeout: 5_000 };

export async function startServer({
  viewerHost, viewerPort, phoneHost, phonePort, tls, pairingTtl,
  airplayReceiver = createAirPlayReceiver(), bluetoothController = createBluetoothController(),
}) {
  const viewerOrigin = `http://${viewerHost}:${viewerPort}`;
  const phoneOrigin = tls ? `https://${phoneHost}:${phonePort}` : undefined;
  const viewer = createHttpServer(HTTP_OPTIONS, servePages(viewerOrigin, "viewer"));
  const phone = tls && createHttpsServer(
    { ...HTTP_OPTIONS, key: tls.key, cert: tls.cert, minVersion: "TLSv1.2" },
    servePages(phoneOrigin, "phone"),
  );
  const stopSignaling = attachSignaling({
    viewer, phone, viewerOrigin, phoneOrigin, pairingTtl, airplayReceiver, bluetoothController,
  });

  async function close() {
    stopSignaling();
    await Promise.all([closeListener(viewer), phone && closeListener(phone)]);
  }
  try {
    await listen(viewer, viewerPort, viewerHost);
    if (phone) await listen(phone, phonePort, phoneHost);
  } catch (error) {
    await close();
    throw error;
  }
  return { viewerOrigin, phoneOrigin, close };
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
}

function closeListener(server) {
  return new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

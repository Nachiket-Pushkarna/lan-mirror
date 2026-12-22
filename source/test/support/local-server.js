import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../../src/server/server.js";
import { prepareTls } from "../../src/server/tls.js";

export async function localServer(t, { pairingTtl, airplayReceiver, bluetoothController, qr = true } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "lan-mirror-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const host = "127.0.0.1";
  const tls = qr ? prepareTls(host, directory) : undefined;
  const [viewerPort, phonePort] = await getPorts(host);
  const server = await startServer({
    viewerHost: host, phoneHost: host, viewerPort, phonePort, tls, pairingTtl, airplayReceiver, bluetoothController,
  });
  t.after(() => server.close());
  const ca = tls && new X509Certificate(readFileSync(tls.certificatePath)).toString();
  return { ...server, tls, ca };
}

async function getPorts(host) {
  const listeners = [createServer(), createServer()];
  try {
    return await Promise.all(listeners.map((server) => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, host, () => resolve(server.address().port));
    })));
  } finally {
    await Promise.all(listeners.map((server) => new Promise((resolve) => server.close(resolve))));
  }
}

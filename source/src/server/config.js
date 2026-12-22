import { networkInterfaces } from "node:os";
import { parseArgs } from "node:util";

export const VIEWER_HOST = "127.0.0.1";
export const VIEWER_PORT = 8080;
export const PHONE_PORT = 8443;
export const PAIRING_TTL_MS = 3 * 60_000;
export const FIRST_MESSAGE_TIMEOUT_MS = 5_000;
export const MAX_SOCKETS = 24;
export const MAX_MESSAGE_BYTES = 32 * 1024;
export const MAX_MESSAGES_PER_SOCKET = 256;

export function getLanInterfaces() {
  return Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
    addresses
      .filter((entry) =>
        entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("169.254."),
      )
      .map((entry) => ({ name, address: entry.address })),
  );
}

export function readOptions(args, interfaces = getLanInterfaces()) {
  const { values } = parseArgs({
    args,
    options: {
      host: { type: "string" },
      "viewer-port": { type: "string", default: String(VIEWER_PORT) },
      "phone-port": { type: "string", default: String(PHONE_PORT) },
      "no-qr": { type: "boolean" },
      "open-viewer": { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) return { help: true };

  const phoneHost = values.host ?? (interfaces.length === 1 ? interfaces[0].address : undefined);
  if (!values["no-qr"] && !interfaces.some(({ address }) => address === phoneHost)) {
    const choices = interfaces.map(({ name, address }) => `  ${address}  (${name})`).join("\n");
    throw new Error(
      "Choose your Wi-Fi or Ethernet IPv4 address with npm start -- --host <address>." +
      (choices ? `\n${choices}` : "\nConnect Windows to your local network first."),
    );
  }

  return {
    viewerHost: VIEWER_HOST,
    viewerPort: parsePort(values["viewer-port"]),
    phoneHost,
    phonePort: parsePort(values["phone-port"]),
    qr: !values["no-qr"],
    openViewer: values["open-viewer"],
  };
}

function parsePort(value) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1024 || port > 65535) {
    throw new Error("Ports must be integers from 1024 through 65535.");
  }
  return port;
}

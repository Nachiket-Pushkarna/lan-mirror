import { randomBytes } from "node:crypto";
import qrcode from "qrcode";
import { WebSocket, WebSocketServer } from "ws";
import { AIRPLAY_PHONE_PATH, AIRPLAY_SIGNAL_PATH, MessageType } from "../shared/protocol.js";
import {
  FIRST_MESSAGE_TIMEOUT_MS, MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SOCKET, MAX_SOCKETS, PAIRING_TTL_MS,
} from "./config.js";
import { parseMessage } from "./messages.js";
import { createAirPlayControl } from "./airplay-control.js";
import { BluetoothMessage } from "../shared/bluetooth.js";

export function attachSignaling({
  viewer, phone, viewerOrigin, phoneOrigin, pairingTtl = PAIRING_TTL_MS, airplayReceiver, bluetoothController,
}) {
  const unusedTokens = new Map();
  const hub = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
  const heartbeat = setInterval(() => {
    for (const socket of hub.clients) {
      if (!socket.alive) socket.terminate();
      else if (socket.readyState === WebSocket.OPEN) {
        socket.alive = false;
        socket.ping();
      }
    }
  }, 60_000).unref();

  attachListener(viewer, viewerOrigin, "viewer");
  if (phone) attachListener(phone, phoneOrigin, "phone");

  function attachListener(server, origin, role) {
    const host = new URL(origin).host;
    server.on("upgrade", (request, connection, head) => {
      if (request.url !== AIRPLAY_SIGNAL_PATH || request.headers.host !== host ||
          request.headers.origin !== origin) {
        rejectUpgrade(connection, "403 Forbidden");
        return;
      }
      if (hub.clients.size >= MAX_SOCKETS) {
        rejectUpgrade(connection, "503 Service Unavailable");
        return;
      }
      hub.handleUpgrade(request, connection, head, (socket) => bindSocket(socket, role));
    });
  }

  function bindSocket(socket, role) {
    let session;
    let messages = 0;
    socket.alive = true;
    const joinTimeout = role === "phone" && setTimeout(() => socket.close(1008, "Join timed out"), FIRST_MESSAGE_TIMEOUT_MS);
    socket.on("pong", () => { socket.alive = true; });
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      clearTimeout(joinTimeout);
      if (session && (role === "viewer" || session.phoneSocket === socket)) {
        endPairing(session, role === "phone"
          ? "The iPhone’s signaling connection closed."
          : "The laptop viewer disconnected.");
      }
    });

    if (role === "viewer") session = createPairing(socket);
    socket.on("message", (data, isBinary) => {
      const message = parseMessage(data, isBinary);
      if (!message || ((role === "phone" || message.type !== BluetoothMessage.INPUT) &&
          ++messages > MAX_MESSAGES_PER_SOCKET)) {
        socket.close(1008, "Invalid signaling message");
        return;
      }
      if (!session && role === "phone" && message.type === MessageType.JOIN) {
        clearTimeout(joinTimeout);
        const candidate = unusedTokens.get(message.token);
        if (!candidate || !candidate.token || Date.now() >= candidate.expiresAt ||
            !begin(candidate, socket)) {
          send(socket, { type: MessageType.END, reason: "This QR code has expired or was already used. Get a new code on the laptop." });
          socket.close(1008, "Pairing unavailable");
        } else {
          session = candidate;
        }
        return;
      }
      if (!session || !relay(session, role, message)) socket.close(1008, "Unexpected signaling message");
    });
  }

  function createPairing(viewerSocket) {
    const session = { viewerSocket, phase: "waiting" };
    send(viewerSocket, { type: MessageType.VIEWER_READY, qrAvailable: Boolean(phoneOrigin) });
    if (!phoneOrigin) return session;

    const token = randomBytes(24).toString("base64url");
    const expiresAt = Date.now() + pairingTtl;
    Object.assign(session, { token, expiresAt });
    session.timer = setTimeout(() => endPairing(session, "This QR code expired. Generate a new one."), pairingTtl).unref();
    unusedTokens.set(token, session);

    const url = `${phoneOrigin}${AIRPLAY_PHONE_PATH}#${token}`;
    qrcode.toDataURL(url, { width: 288, margin: 3, errorCorrectionLevel: "M" })
      .then((qr) => {
        if (session.token === token) send(viewerSocket, { type: MessageType.PAIRING, url, qr, expiresAt });
      })
      .catch(() => endPairing(session, "The QR code could not be generated."));
    return session;
  }

  function begin(session, phoneSocket) {
    if (session.phase !== "waiting" ||
        session.viewerSocket.readyState !== WebSocket.OPEN) return false;

    forgetToken(session);
    session.phoneSocket = phoneSocket;
    session.phase = "paired";
    send(session.viewerSocket, { type: MessageType.PAIRED });
    if (phoneSocket) send(phoneSocket, { type: MessageType.PAIRED });
    void startAirPlay(session, phoneSocket);
    return true;
  }

  async function startAirPlay(session, phoneSocket) {
    try {
      session.receiver = airplayReceiver.start({
        onExit: () => endPairing(session, "The AirPlay receiver closed."),
        onMirroring: (directInput = false) => {
          session.control ??= createAirPlayControl(bluetoothController, (message) => send(session.viewerSocket, message), directInput);
          send(session.viewerSocket, { type: MessageType.AIRPLAY_STREAM, directInput });
        },
        onInput: (event) => session.control?.rendererInput(event),
        onVideoError: () => endPairing(session, "UxPlay could not display the video in its Windows renderer."),
        onVideoStopped: () => {
          session.control?.stop();
          session.control = undefined;
          send(session.viewerSocket, { type: MessageType.AIRPLAY_READY, pin: session.receiver.pin });
        },
      });
      await session.receiver.ready;
      if (session.phase === "ended") return;
      send(session.viewerSocket, { type: MessageType.AIRPLAY_READY, pin: session.receiver.pin });
      if (phoneSocket) {
        send(phoneSocket, { type: MessageType.AIRPLAY_READY });
        session.phoneSocket = undefined;
        phoneSocket.close(1000);
      }
    } catch (error) {
      endPairing(session, error.message);
    }
  }

  function relay(session, role, message) {
    if (role !== "viewer") return false;
    if (message.type === MessageType.START_AIRPLAY) return begin(session);
    if (message.type === MessageType.END) {
      endPairing(session, "Sharing ended.");
      return true;
    }
    return session.control?.receive(message) ?? false;
  }

  function forgetToken(session) {
    unusedTokens.delete(session.token);
    clearTimeout(session.timer);
    session.token = undefined;
  }

  function endPairing(session, reason) {
    if (session.phase === "ended") return;
    session.phase = "ended";
    forgetToken(session);
    session.control?.stop();
    session.receiver?.stop();
    for (const socket of [session.viewerSocket, session.phoneSocket]) {
      if (socket?.readyState !== WebSocket.OPEN) continue;
      send(socket, { type: MessageType.END, reason });
      socket.close(1000);
    }
  }

  return () => {
    clearInterval(heartbeat);
    for (const socket of hub.clients) socket.terminate();
    hub.close();
  };
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function rejectUpgrade(socket, status) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

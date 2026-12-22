import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { get } from "node:https";
import { test } from "node:test";
import { checkServerIdentity } from "node:tls";
import { WebSocket } from "ws";
import { getVideoEvent } from "../src/server/airplay.js";
import { makeKeyboardState } from "../src/web/airplay/keys.js";
import { parseMessage } from "../src/server/messages.js";
import { localServer } from "./support/local-server.js";

test("phone page uses verified HTTPS and neither listener exposes private files", async (t) => {
  const { viewerOrigin, phoneOrigin, ca, tls } = await localServer(t);
  const viewer = await fetch(viewerOrigin);
  assert.equal(viewer.status, 200);
  const viewerPage = await viewer.text();
  assert.match(viewerPage, /Start AirPlay/);
  assert.doesNotMatch(viewerPage, />Browser</);
  assert.match(viewer.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal((await fetch(`${viewerOrigin}/phone`)).status, 404);

  assert.equal((await fetch(`${viewerOrigin}/viewer/main.js`)).status, 404);
  const phone = await httpsStatus(`${phoneOrigin}/airplay-phone`, { ca });
  assert.equal(phone.statusCode, 200);
  assert.equal(await httpsStatus(`${phoneOrigin}/`, { ca }).then((response) => response.statusCode), 404);
  assert.equal(await httpsStatus(`${phoneOrigin}/server-key.pem`, { ca }).then((response) => response.statusCode), 404);
  assert.equal(await httpsStatus(`${phoneOrigin}/airplay-phone`, {
    ca,
    headers: { host: "unrelated.example" },
    checkServerIdentity: (_servername, cert) => checkServerIdentity("127.0.0.1", cert),
  }).then((response) => response.statusCode), 403);
  assert.equal((await httpsStatus(`${phoneOrigin}/phone`, { ca })).statusCode, 404);
  await assert.rejects(() => httpsStatus(`${phoneOrigin}/airplay-phone`, {}), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });

  const profile = readFileSync(tls.profilePath, "utf8");
  assert.deepEqual(
    [...profile.matchAll(/<key>PayloadType<\/key>\s*<string>([^<]+)<\/string>/g)].map((match) => match[1]),
    ["Configuration", "com.apple.security.root"],
  );
  const certificateFields = [...profile.matchAll(/<data>([^<]+)<\/data>/g)];
  assert.equal(certificateFields.length, 1);
  assert.deepEqual(Buffer.from(certificateFields[0][1], "base64"), readFileSync(tls.certificatePath));
});

test("the local viewer can start AirPlay without a QR listener or certificate", async (t) => {
  let stops = 0;
  const { viewerOrigin, phoneOrigin } = await localServer(t, {
    qr: false,
    airplayReceiver: { start: () => ({ pin: "4821", ready: Promise.resolve(), stop() { stops++; } }) },
  });
  assert.equal(phoneOrigin, undefined);
  const viewer = await connect(t, viewerOrigin);
  assert.deepEqual(viewer.ready, { type: "viewer-ready", qrAvailable: false });
  viewer.send({ type: "start-airplay" });
  assert.equal((await viewer.next()).type, "paired");
  assert.deepEqual(await viewer.next(), { type: "airplay-ready", pin: "4821" });
  viewer.send({ type: "end" });
  assert.equal((await viewer.next()).type, "end");
  assert.equal(stops, 1);
});

test("rejects retired signaling, cross-origin sockets and phone attempts to start the receiver directly", async (t) => {
  const { viewerOrigin, phoneOrigin, ca } = await localServer(t);
  const socket = new WebSocket(webSocketUrl(viewerOrigin), { origin: "https://unrelated.example" });
  t.after(() => socket.terminate());
  await assert.rejects(once(socket, "open"), /403/);
  const retired = new WebSocket(webSocketUrl(viewerOrigin, "/signal"), { origin: viewerOrigin });
  t.after(() => retired.terminate());
  await assert.rejects(once(retired, "open"), /403/);

  const phone = await connect(t, phoneOrigin, ca);
  const closed = once(phone.socket, "close");
  phone.send({ type: "start-airplay" });
  assert.equal((await closed)[0], 1008);
});

test("an unused QR code expires and cannot be redeemed", async (t) => {
  const { viewerOrigin, phoneOrigin, ca } = await localServer(t, { pairingTtl: 350 });
  const viewer = await connect(t, viewerOrigin);
  const pairing = await viewer.next();
  assert.equal((await viewer.next()).type, "end");
  const phone = await connect(t, phoneOrigin, ca);
  phone.send({ type: "join", token: new URL(pairing.url).hash.slice(1) });
  assert.equal((await phone.next()).type, "end");
});

test("an AirPlay QR starts the receiver once and keeps it running after the phone page leaves", async (t) => {
  let starts = 0;
  let stops = 0;
  let callbacks;
  let inputEvents;
  let inputStops = 0;
  const reports = [];
  let selected;
  const selection = new Promise((resolve) => { selected = resolve; });
  const { viewerOrigin, phoneOrigin, ca } = await localServer(t, {
    airplayReceiver: {
      start(events) {
        starts++;
        callbacks = events;
        return { pin: "4821", ready: Promise.resolve(), stop: () => { stops++; } };
      },
    },
    bluetoothController: {
      start(events) {
        inputEvents = events;
        return {
          send(report) {
            reports.push(report);
            if (report === "select") selected();
          },
          stop: () => { inputStops++; },
        };
      },
    },
  });
  const viewer = await connect(t, viewerOrigin, undefined, "/airplay-signal");
  const pairing = await viewer.next();
  const link = new URL(pairing.url);
  const token = link.hash.slice(1);
  assert.equal(link.pathname, "/airplay-phone");
  assert.equal(starts, 0);

  assert.equal(starts, 0);

  const phone = await connect(t, phoneOrigin, ca, "/airplay-signal");
  const phoneClosed = once(phone.socket, "close");
  phone.send({ type: "join", token });
  assert.equal((await viewer.next()).type, "paired");
  assert.equal((await phone.next()).type, "paired");
  assert.deepEqual(await viewer.next(), { type: "airplay-ready", pin: "4821" });
  assert.deepEqual(await phone.next(), { type: "airplay-ready" });
  await phoneClosed;
  assert.equal(stops, 0);

  const replay = await connect(t, phoneOrigin, ca, "/airplay-signal");
  replay.send({ type: "join", token });
  assert.equal((await replay.next()).type, "end");
  assert.equal(starts, 1);

  callbacks.onMirroring();
  assert.equal((await viewer.next()).type, "airplay-stream");

  const unpaired = await connect(t, phoneOrigin, ca, "/airplay-signal");
  const unpairedClosed = once(unpaired.socket, "close");
  unpaired.send({ type: "bluetooth-start" });
  assert.equal((await unpairedClosed)[0], 1008);
  assert.equal(inputEvents, undefined);

  viewer.send({ type: "bluetooth-start" });
  assert.equal((await viewer.next()).status, "starting");
  inputEvents.onStatus("paired");
  assert.equal((await viewer.next()).status, "paired");
  const keyboard = { kind: "keyboard", modifiers: 0, keys: [4] };
  viewer.send({ type: "bluetooth-input", report: keyboard });
  viewer.send({ type: "bluetooth-select" });
  await selection;
  inputEvents.onStatus("active");
  assert.equal((await viewer.next()).status, "active");
  viewer.send({ type: "bluetooth-input", report: keyboard });
  viewer.send({ type: "bluetooth-release" });
  viewer.send({ type: "bluetooth-stop" });
  assert.equal((await viewer.next()).status, "stopped");
  assert.equal(inputStops, 1);
  assert.deepEqual(reports, ["select", JSON.stringify(keyboard), "release"]);
  assert.equal(stops, 0);

  viewer.send({ type: "end" });
  assert.equal((await viewer.next()).type, "end");
  assert.equal(stops, 1);
});

test("malformed, binary and oversized-field messages are rejected", () => {
  const parse = (value, binary = false) => parseMessage(Buffer.from(JSON.stringify(value)), binary);
  assert.equal(parse(null), null);
  assert.equal(parse({ type: "join", token: ["a".repeat(32)] }), null);
  assert.equal(parse({ type: "offer", sdp: "bad" }), null);
  assert.equal(parse({ type: "end" }, true), null);
  assert.equal(parse({ type: "ice", candidate: { candidate: "x".repeat(2049), sdpMid: "0" } }), null);
  assert.equal(parse({ type: "bluetooth-input", report: { kind: "pointer", buttons: 0, dx: 999, dy: 0, wheel: 0 } }), null);
  assert.equal(parse({ type: "bluetooth-input", report: { kind: "keyboard", modifiers: 0, keys: [255] } }), null);
  assert.equal(parseMessage(Buffer.from("{"), false), null);
});

test("AirPlay reports video separately from receiver and transport startup", () => {
  assert.equal(getVideoEvent("Initialized server socket(s)"), undefined);
  assert.equal(getVideoEvent("raop_rtp_mirror starting mirroring"), undefined);
  assert.equal(getVideoEvent("Begin streaming to GStreamer video pipeline"), "streaming");
  assert.equal(getVideoEvent("GStreamer error (video): d3d12videosink0 failed"), "error");
});

test("Bluetooth keyboard reports release individual keys and reset modifiers", () => {
  const keyboard = makeKeyboardState();
  assert.deepEqual(keyboard.update({ code: "ShiftLeft" }, true), { kind: "keyboard", modifiers: 2, keys: [] });
  assert.deepEqual(keyboard.update({ code: "KeyA" }, true), { kind: "keyboard", modifiers: 2, keys: [4] });
  assert.deepEqual(keyboard.update({ code: "KeyA" }, false), { kind: "keyboard", modifiers: 2, keys: [] });
  keyboard.clear();
  assert.deepEqual(keyboard.update({ code: "Digit1" }, true), { kind: "keyboard", modifiers: 0, keys: [30] });
});

function httpsStatus(url, options) {
  return new Promise((resolve, reject) => {
    get(url, options, (response) => {
      response.resume();
      resolve(response);
    }).on("error", reject);
  });
}

async function connect(t, origin, ca, path) {
  const socket = new WebSocket(webSocketUrl(origin, path), { origin, ca });
  t.after(() => socket.terminate());
  // Subscribe before opening, since the server may immediately send a QR code.
  const messages = [];
  let notify;
  socket.on("message", (value) => {
    messages.push(JSON.parse(value));
    notify?.();
  });
  await once(socket, "open");
  const connection = {
    socket,
    send: (value) => socket.send(JSON.stringify(value)),
    async next() {
      if (!messages.length) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Timed out waiting for signaling")), 3000);
          notify = () => {
            clearTimeout(timer);
            notify = undefined;
            resolve();
          };
        });
      }
      return messages.shift();
    },
  };
  if (!ca) connection.ready = await connection.next();
  return connection;
}

function webSocketUrl(origin, path = "/airplay-signal") {
  return `${origin.replace("http", "ws")}${path}`;
}

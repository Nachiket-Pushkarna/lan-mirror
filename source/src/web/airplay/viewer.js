import { AIRPLAY_RECEIVER_NAME, AIRPLAY_SIGNAL_PATH, MessageType } from "../shared/protocol.js";
import { connectSignaling } from "../common/signal.js";
import { BluetoothMessage } from "../shared/bluetooth.js";
import { setupBluetoothControls } from "./control.js";

const ui = {
  status: document.querySelector("#status"),
  title: document.querySelector("#stage-title"),
  detail: document.querySelector("#stage-message"),
  qr: document.querySelector("#qr"),
  qrPanel: document.querySelector("#qr-panel"),
  qrPlaceholder: document.querySelector("#qr-placeholder"),
  pinPanel: document.querySelector("#pin-panel"),
  pin: document.querySelector("#pin"),
  newCode: document.querySelector("#new-code"),
  start: document.querySelector("#start-airplay"),
  stop: document.querySelector("#stop"),
};

let current;
const controls = setupBluetoothControls((message) => current?.send(message));

ui.newCode.addEventListener("click", () => startPairing());
ui.start.addEventListener("click", () => {
  ui.start.disabled = true;
  if (current) current.send({ type: MessageType.START_AIRPLAY });
  else startPairing(true);
});
ui.stop.addEventListener("click", () => end("AirPlay stopped."));
window.addEventListener("pagehide", close);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) startPairing();
});

startPairing();

function startPairing(startNow = false) {
  close();
  ui.start.disabled = true;
  clearCode("Preparing QR code");
  show("Connecting to LAN Mirror", "Mirror across iPhone apps", "The video opens in its own Windows window.");
  const session = connectSignaling({
    path: AIRPLAY_SIGNAL_PATH,
    onMessage(message) {
      if (current !== session) return;
      if (message.type === MessageType.VIEWER_READY && startNow) {
        session.send({ type: MessageType.START_AIRPLAY });
        return;
      }
      handleMessage(message);
    },
    onClose() {
      if (current === session) end("The local signaling connection closed.");
    },
    onError() {
      if (current === session) end("Could not connect to the local LAN Mirror server.");
    },
  });
  current = session;
}

function handleMessage(message) {
  switch (message.type) {
    case MessageType.VIEWER_READY:
      ui.qrPanel.hidden = !message.qrAvailable;
      ui.start.disabled = false;
      show("Ready to connect", "Mirror across iPhone apps", "Start AirPlay, then connect from your iPhone.");
      break;
    case MessageType.PAIRING:
      ui.qr.src = message.qr;
      ui.qr.hidden = false;
      ui.qrPlaceholder.hidden = true;
      break;
    case MessageType.PAIRED:
      clearCode("iPhone paired");
      ui.start.disabled = true;
      ui.stop.disabled = false;
      show("Starting receiver", "Starting AirPlay", "Keep this setup window open while the receiver starts.");
      break;
    case MessageType.AIRPLAY_READY:
      controls.hide();
      ui.pin.textContent = message.pin;
      ui.pinPanel.hidden = false;
      show("Receiver ready", `Select ${AIRPLAY_RECEIVER_NAME}`, "Use Screen Mirroring in Control Center. The video opens in its own Windows window.");
      break;
    case MessageType.AIRPLAY_STREAM:
      controls.show(message.directInput);
      show("AirPlay connected", "Mirroring in Windows", "You can switch apps on your iPhone. Keep this setup window open.");
      break;
    case BluetoothMessage.STATUS:
      controls.update(message);
      break;
    case MessageType.END:
      end(message.reason);
      break;
  }
}

function end(reason) {
  close();
  clearCode("Session ended");
  ui.start.disabled = false;
  show("Session ended", reason, "Start AirPlay again to reconnect.");
}

function close() {
  controls.hide();
  const previous = current;
  current = undefined;
  previous?.send({ type: MessageType.END });
  previous?.close();
}

function clearCode(label) {
  ui.qr.removeAttribute("src");
  ui.qr.hidden = true;
  ui.qrPlaceholder.textContent = label;
  ui.qrPlaceholder.hidden = false;
  ui.pin.textContent = "";
  ui.pinPanel.hidden = true;
  ui.stop.disabled = true;
}

function show(status, title, detail) {
  ui.status.textContent = status;
  ui.status.dataset.live = String(status === "AirPlay connected");
  ui.title.textContent = title;
  ui.detail.textContent = detail;
}

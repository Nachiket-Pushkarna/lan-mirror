import { AIRPLAY_RECEIVER_NAME, AIRPLAY_SIGNAL_PATH, MessageType, TOKEN_PATTERN } from "../shared/protocol.js";
import { connectSignaling } from "../common/signal.js";

const token = location.hash.slice(1);
history.replaceState(null, "", location.pathname);

const status = document.querySelector("#status");
const heading = document.querySelector("#heading");
const detail = document.querySelector("#detail");

if (TOKEN_PATTERN.test(token)) {
  const signal = connectSignaling({
    path: AIRPLAY_SIGNAL_PATH,
    onOpen: () => signal.send({ type: MessageType.JOIN, token }),
    onMessage(message) {
      switch (message.type) {
        case MessageType.PAIRED:
          show("Paired", "Starting AirPlay", "The laptop is preparing your receiver.");
          break;
        case MessageType.AIRPLAY_READY:
          show("Receiver ready", "Connect in Control Center", "You can leave this page after connecting.");
          document.querySelector("#receiver").textContent = AIRPLAY_RECEIVER_NAME;
          document.querySelector("#instructions").hidden = false;
          signal.close();
          break;
        case MessageType.END:
          show("Pairing ended", "Scan a fresh QR code", message.reason);
          signal.close();
          break;
      }
    },
    onClose: () => show("Disconnected", "Scan a fresh QR code", "Start a new session on the laptop."),
    onError: () => {
      show("Connection failed", "Could not reach the laptop", "Check your Wi-Fi and try a fresh QR code.");
      signal.close();
    },
  });
} else {
  show("Pairing required", "Scan a fresh QR code", "Open AirPlay mode on the laptop to get a pairing link.");
}

function show(label, title, description) {
  status.textContent = label;
  heading.textContent = title;
  detail.textContent = description;
}

import { AIRPLAY_SIGNAL_PATH } from "../shared/protocol.js";

export function connectSignaling({ path = AIRPLAY_SIGNAL_PATH, onOpen, onMessage, onClose, onError }) {
  const url = new URL(path, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  let queue = Promise.resolve();
  let active = true;
  const openTimeout = setTimeout(() => {
    if (active && socket.readyState !== WebSocket.OPEN) onError();
  }, 8_000);

  socket.addEventListener("open", () => {
    clearTimeout(openTimeout);
    if (active) onOpen?.();
  });
  socket.addEventListener("message", ({ data }) => {
    queue = queue.then(() => {
      if (active) return onMessage(JSON.parse(data));
    }).catch(() => {
      if (active) onError();
    });
  });
  socket.addEventListener("close", () => {
    clearTimeout(openTimeout);
    void queue.then(() => {
      if (active) onClose();
    });
  });
  socket.addEventListener("error", () => {
    if (active) onError();
  });

  return {
    send(message) {
      if (active && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    close() {
      active = false;
      clearTimeout(openTimeout);
      socket.close();
    },
  };
}

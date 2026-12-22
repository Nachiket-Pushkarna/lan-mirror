import { MessageType, TOKEN_PATTERN } from "../shared/protocol.js";
import { parseBluetoothMessage } from "./bluetooth-messages.js";

export function parseMessage(data, isBinary) {
  if (isBinary) return null;
  let message;
  try {
    message = JSON.parse(data.toString());
  } catch {
    return null;
  }
  if (!message || typeof message !== "object") return null;

  switch (message.type) {
    case MessageType.JOIN:
      return typeof message.token === "string" && TOKEN_PATTERN.test(message.token)
        ? { type: message.type, token: message.token }
        : null;
    case MessageType.START_AIRPLAY:
    case MessageType.END:
      return { type: message.type };
    default:
      return parseBluetoothMessage(message);
  }
}

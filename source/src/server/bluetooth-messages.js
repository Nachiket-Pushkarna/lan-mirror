import { BluetoothMessage } from "../shared/bluetooth.js";

export function parseBluetoothMessage(message) {
  switch (message.type) {
    case BluetoothMessage.START:
    case BluetoothMessage.SELECT:
    case BluetoothMessage.STOP:
    case BluetoothMessage.RELEASE:
      return { type: message.type };
    case BluetoothMessage.INPUT:
      return parseInput(message);
    default:
      return null;
  }
}

function parseInput({ type, report }) {
  if (!report) return null;
  if (report.kind === "pointer") {
    const { kind, buttons, dx, dy, wheel } = report;
    if (!integerBetween(buttons, 0, 7) || !integerBetween(dx, -127, 127) ||
        !integerBetween(dy, -127, 127) || !integerBetween(wheel, -8, 8)) return null;
    return { type, report: { kind, buttons, dx, dy, wheel } };
  }
  if (report.kind === "keyboard") {
    const { kind, modifiers, keys } = report;
    if (!integerBetween(modifiers, 0, 255) || !Array.isArray(keys) ||
        keys.length > 6 || !keys.every((key) => integerBetween(key, 4, 101))) return null;
    return { type, report: { kind, modifiers, keys } };
  }
  return null;
}

function integerBetween(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

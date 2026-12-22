import { BluetoothMessage, BluetoothStatus } from "../shared/bluetooth.js";
import { makeKeyboardState } from "./keys.js";

export function setupBluetoothControls(send) {
  const panel = document.querySelector("#control-panel");
  const start = document.querySelector("#control-start");
  const select = document.querySelector("#control-select");
  const stop = document.querySelector("#control-stop");
  const description = document.querySelector("#control-description");
  const pad = document.querySelector("#control-pad");
  const keyboard = makeKeyboardState();
  let status = BluetoothStatus.STOPPED;
  let buttons = 0;
  let dx = 0;
  let dy = 0;
  let wheel = 0;
  let frame;
  let directInput = false;

  start.onclick = () => send({ type: BluetoothMessage.START });
  select.onclick = () => send({ type: BluetoothMessage.SELECT });
  stop.onclick = () => send({ type: BluetoothMessage.STOP });

  pad.addEventListener("pointerdown", (event) => {
    if (!canSend()) {
      pad.focus({ preventScroll: true });
      const lock = pad.requestPointerLock?.();
      lock?.catch(() => {});
      return;
    }
    buttons = event.buttons & 7;
    flushPointer();
  });
  pad.addEventListener("pointerup", (event) => {
    if (!canSend()) return;
    buttons = event.buttons & 7;
    flushPointer();
  });
  pad.addEventListener("pointermove", (event) => {
    if (!canSend()) return;
    dx += event.movementX;
    dy += event.movementY;
    schedulePointer();
  });
  pad.addEventListener("pointerleave", () => {
    if (document.pointerLockElement !== pad) release();
  });
  pad.addEventListener("wheel", (event) => {
    if (!canSend()) return;
    event.preventDefault();
    wheel -= Math.sign(event.deltaY);
    schedulePointer();
  }, { passive: false });
  pad.addEventListener("contextmenu", (event) => event.preventDefault());
  pad.addEventListener("keydown", (event) => key(event, true));
  pad.addEventListener("keyup", (event) => key(event, false));
  pad.addEventListener("blur", release);
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement !== pad) {
      release();
      pad.blur();
    }
  });

  function canSend() {
    return status === BluetoothStatus.ACTIVE && (document.activeElement === pad || document.pointerLockElement === pad);
  }

  function schedulePointer() {
    frame ??= requestAnimationFrame(flushPointer);
  }

  function flushPointer() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    if (!canSend()) return;
    send({
      type: BluetoothMessage.INPUT,
      report: { kind: "pointer", buttons, dx: clamp(dx, 127), dy: clamp(dy, 127), wheel: clamp(wheel, 8) },
    });
    dx = dy = wheel = 0;
  }

  function key(event, down) {
    if (event.key === "Escape") {
      if (document.pointerLockElement === pad) document.exitPointerLock();
      pad.blur();
      return;
    }
    if (event.key === "Tab" || !canSend()) return;
    const report = keyboard.update(event, down);
    if (!report) return;
    event.preventDefault();
    if (!event.repeat) send({ type: BluetoothMessage.INPUT, report });
  }

  function release() {
    keyboard.clear();
    dx = dy = wheel = buttons = 0;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    if (!directInput && status === BluetoothStatus.ACTIVE) send({ type: BluetoothMessage.RELEASE });
  }

  function update(message) {
    if (message.status !== BluetoothStatus.ACTIVE) {
      release();
      if (document.pointerLockElement === pad) document.exitPointerLock();
    }
    status = message.status;
    const messages = {
      [BluetoothStatus.STARTING]: "Starting Bluetooth input on Windows.",
      [BluetoothStatus.WAITING]: `In AssistiveTouch → Devices → Bluetooth Devices on your iPhone, pair ${message.laptopName}. If you paired an older version, forget that accessory and pair it again.`,
      [BluetoothStatus.PAIRED]: "One device is ready. Confirm it is your iPhone before enabling input.",
      [BluetoothStatus.MULTIPLE]: "More than one device is connected. Leave just your iPhone connected to this Bluetooth accessory.",
      [BluetoothStatus.ACTIVE]: directInput
        ? "Tap or swipe with one finger in the mirror window. Mouse and keyboard also work there."
        : "Click the trackpad to take control. Press Esc or leave the trackpad to return to Windows.",
      [BluetoothStatus.STOPPED]: "Pair your iPhone over Bluetooth to use your PC mouse and keyboard.",
      [BluetoothStatus.ERROR]: message.detail ?? "Bluetooth control stopped. Check Bluetooth on both devices and retry.",
    };
    description.textContent = messages[status];
    start.hidden = ![BluetoothStatus.STOPPED, BluetoothStatus.ERROR].includes(status);
    select.hidden = status !== BluetoothStatus.PAIRED;
    stop.hidden = start.hidden === false;
    pad.hidden = directInput || status !== BluetoothStatus.ACTIVE;
  }

  return {
    show(useDirectInput) {
      directInput = useDirectInput === true;
      panel.hidden = false;
    },
    hide() {
      update({ status: BluetoothStatus.STOPPED });
      panel.hidden = true;
    },
    update,
  };
}

function clamp(value, limit) {
  return Math.trunc(Math.max(-limit, Math.min(limit, value)));
}

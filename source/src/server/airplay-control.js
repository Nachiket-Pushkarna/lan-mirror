import { hostname } from "node:os";
import { BluetoothMessage, BluetoothStatus } from "../shared/bluetooth.js";
import { createRendererInput } from "./renderer-input.js";

const MAX_INPUT_PER_SECOND = 150;

// Owns control for exactly one AirPlay viewer and never sends to the LAN phone page.
export function createAirPlayControl(controller, send, directInput = false) {
  let bridge;
  let status = BluetoothStatus.STOPPED;
  let windowStart = 0;
  let inputCount = 0;
  const renderer = createRendererInput((report) => {
    if (report === "release") bridge?.send(report);
    else sendInput(report);
  });

  function publish(next, detail) {
    if (next !== BluetoothStatus.ACTIVE) renderer.clear();
    status = next;
    send({ type: BluetoothMessage.STATUS, status, laptopName: hostname(), detail });
  }

  function stop() {
    bridge?.stop();
    bridge = undefined;
    status = BluetoothStatus.STOPPED;
    renderer.clear();
  }

  function start() {
    if (bridge) return;
    try {
      const next = controller.start({
        directInput,
        onMotionComplete() {
          if (bridge === next && status === BluetoothStatus.ACTIVE) renderer.motionComplete();
        },
        onSwipeComplete() {
          if (bridge === next) renderer.swipeComplete();
        },
        onStatus(value) {
          if (bridge !== next) return;
          publish(value);
        },
        onExit() {
          if (bridge !== next) return;
          bridge = undefined;
          publish(BluetoothStatus.ERROR);
        },
      });
      bridge = next;
      publish(BluetoothStatus.STARTING);
    } catch (error) {
      publish(BluetoothStatus.ERROR, error.message);
    }
  }

  function receive(message) {
    switch (message.type) {
      case BluetoothMessage.START:
        start();
        return true;
      case BluetoothMessage.STOP:
        stop();
        publish(BluetoothStatus.STOPPED);
        return true;
      case BluetoothMessage.SELECT:
        if (status === BluetoothStatus.PAIRED) bridge?.send("select");
        return true;
      case BluetoothMessage.RELEASE:
        if (!directInput && status === BluetoothStatus.ACTIVE) bridge?.send("release");
        return true;
      case BluetoothMessage.INPUT:
        if (!directInput && status === BluetoothStatus.ACTIVE) sendInput(message.report);
        return true;
      default:
        return false;
    }
  }

  function sendInput(report) {
    const time = Date.now();
    if (time - windowStart >= 1000) {
      windowStart = time;
      inputCount = 0;
    }
    if (!report.motion && ++inputCount > MAX_INPUT_PER_SECOND) {
      stop();
      publish(BluetoothStatus.ERROR, "Input was stopped because the controller could not keep up.");
      return;
    }
    bridge?.send(JSON.stringify(report));
  }

  return {
    receive,
    stop,
    rendererInput(event) {
      if (directInput && status === BluetoothStatus.ACTIVE) renderer.receive(event);
    },
  };
}

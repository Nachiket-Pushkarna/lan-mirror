import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { BluetoothStatus } from "../shared/bluetooth.js";

const START_TIMEOUT_MS = 14_000;
const STOP_TIMEOUT_MS = 3_000;
const MAX_PENDING_INPUT_BYTES = 4096;
const helperStatuses = new Set([
  BluetoothStatus.WAITING, BluetoothStatus.PAIRED, BluetoothStatus.MULTIPLE, BluetoothStatus.ACTIVE,
  BluetoothStatus.ERROR,
]);

export function createBluetoothController() {
  let current;
  return {
    start({ directInput, onMotionComplete, onSwipeComplete, onStatus, onExit }) {
      if (current) throw new Error("The previous Bluetooth controller is still stopping. Try again in a moment.");
      const executable = process.env.LAN_MIRROR_BLUETOOTH ?? (process.platform === "win32" &&
        process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "LanMirror", "Input-absolute-v1", "LanMirrorInput.exe"));
      if (!executable || !isAbsolute(executable) || !existsSync(executable)) {
        throw new Error("Build the Windows input helper with windows/input/build.ps1 first.");
      }
      const child = spawn(executable, [], {
        cwd: dirname(executable),
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      current = child;
      let stopping = false;
      let stopTimer;
      const startTimer = setTimeout(() => {
        onStatus(BluetoothStatus.ERROR);
        stop();
      }, START_TIMEOUT_MS).unref();

      function stop() {
        if (stopping) return;
        stopping = true;
        clearTimeout(startTimer);
        child.stdin.end("stop\n");
        stopTimer = setTimeout(() => child.kill(), STOP_TIMEOUT_MS).unref();
      }

      function send(line) {
        if (stopping) return;
        if (child.stdin.writableLength > MAX_PENDING_INPUT_BYTES) {
          onStatus(BluetoothStatus.ERROR);
          stop();
          return;
        }
        child.stdin.write(`${line}\n`);
      }

      createInterface({ input: child.stdout }).on("line", (line) => {
        if (stopping) return;
        try {
          const { status, motionComplete, swipeComplete } = JSON.parse(line);
          if (directInput && motionComplete === true) onMotionComplete();
          if (directInput && swipeComplete === true) onSwipeComplete();
          if (!helperStatuses.has(status)) return;
          clearTimeout(startTimer);
          onStatus(status);
        } catch {
          // Ignore incidental process output. Forward only recognized status values.
        }
      });
      child.stdin.on("error", stop);
      child.once("error", () => onStatus(BluetoothStatus.ERROR));
      child.once("close", () => {
        clearTimeout(startTimer);
        clearTimeout(stopTimer);
        current = undefined;
        onExit();
      });
      return { send, stop };
    },
  };
}

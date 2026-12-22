import { spawn } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { AIRPLAY_RECEIVER_NAME } from "../shared/protocol.js";
import { parseRendererInput } from "./renderer-input.js";

const AIRPLAY_PORT = "35180";
const AIRPLAY_RESOLUTION = "1920x1080@60";
const AIRPLAY_FPS = "60";
const START_TIMEOUT_MS = 20_000;

export function createAirPlayReceiver() {
  let running;

  return {
    start({ onExit, onMirroring, onVideoError, onVideoStopped, onInput }) {
      if (running) throw new Error("An AirPlay receiver is already running in this app. End that session first.");
      const executable = receiverPath();
      if (!executable || !isAbsolute(executable) || !existsSync(executable)) {
        throw new Error("UxPlay is missing on this PC. Install it or set LAN_MIRROR_UXPLAY to its executable path.");
      }
      const directInput = supportsDirectInput(executable);

      const pin = String(randomInt(1000, 10_000));
      const child = spawn(executable, [
        "-n", AIRPLAY_RECEIVER_NAME, "-nh", "-pin", pin, "-p", AIRPLAY_PORT,
        "-s", AIRPLAY_RESOLUTION, "-fps", AIRPLAY_FPS, "-vs", "d3d12videosink",
        // Present decoded frames as soon as possible instead of waiting for audio timestamps.
        "-vsync", "no",
      ], {
        cwd: dirname(executable),
        env: { ...process.env, LAN_MIRROR_NAVIGATION: directInput ? "1" : "0" },
        // UxPlay needs to show its Direct3D renderer on the Windows desktop.
        stdio: ["ignore", "pipe", "pipe"],
      });
      running = child;

      let started = false;
      let stopped = false;
      let ready;
      let fail;
      const startup = new Promise((resolve, reject) => {
        ready = resolve;
        fail = reject;
      });
      const timer = setTimeout(() => {
        fail(new Error("UxPlay did not start. Close any standalone UxPlay window and try again."));
        stop();
      }, START_TIMEOUT_MS).unref();

      function stop() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        child.kill();
      }

      function readLine(line) {
        if (stopped) return;
        if (!started && line.includes("Initialized server socket(s)")) {
          started = true;
          clearTimeout(timer);
          ready();
        }
        const videoEvent = getVideoEvent(line);
        if (videoEvent === "streaming") onMirroring(directInput);
        if (videoEvent === "error") onVideoError();
        if (videoEvent === "stopped") onVideoStopped();
      }

      for (const input of [child.stdout, child.stderr]) {
        const lines = createInterface({ input });
        lines.on("line", (line) => {
          const event = directInput && input === child.stderr && parseRendererInput(line);
          if (event && !stopped) onInput(event);
          else readLine(line);
        });
        lines.on("error", stop);
      }

      child.once("error", () => {
        fail(new Error("Windows could not launch UxPlay. Check the receiver installation."));
      });
      child.once("close", () => {
        running = undefined;
        clearTimeout(timer);
        if (!started) fail(new Error("UxPlay stopped before opening. Close any standalone UxPlay window and retry."));
        if (started && !stopped) onExit();
      });

      return { pin, ready: startup, stop };
    },
  };
}

export function getVideoEvent(line) {
  if (line.includes("Begin streaming to GStreamer video pipeline")) return "streaming";
  if (line.includes("GStreamer: End-Of-Stream (video)")) return "stopped";
  if (line.includes("GStreamer error (video):") ||
      line.includes("Failed to initialize GStreamer video renderer") ||
      line.includes("GStreamer gst_parse_launch failed to create video pipeline")) return "error";
  return undefined;
}

function receiverPath() {
  if (process.env.LAN_MIRROR_UXPLAY) return process.env.LAN_MIRROR_UXPLAY;
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    const directory = join(process.env.LOCALAPPDATA, "UxPlay", "msys64", "ucrt64", "bin");
    const existing = join(directory, "uxplay.exe");
    if (supportsDirectInput(existing)) return existing;
    const direct = join(directory, "uxplay-lan-mirror.exe");
    return existsSync(direct) ? direct : existing;
  }
  return undefined;
}

function supportsDirectInput(executable) {
  if (executable.endsWith("uxplay-lan-mirror.exe")) return true;
  const marker = join(dirname(executable), "uxplay-direct.sha256");
  if (!existsSync(marker) || !existsSync(executable)) return false;
  const hash = createHash("sha256").update(readFileSync(executable)).digest("hex");
  return hash === readFileSync(marker, "utf8").trim().toLowerCase();
}

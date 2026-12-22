import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export function openWindowsViewer(origin) {
  if (process.platform !== "win32") return;
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
    .filter(Boolean)
    .map((directory) => join(directory, "Microsoft", "Edge", "Application", "msedge.exe"))
    .find(existsSync);
  if (!edge || !process.env.LOCALAPPDATA) {
    console.log("Open the viewer address above in your browser.");
    return;
  }
  const child = spawn(edge, [
    "--app=" + origin,
    "--user-data-dir=" + join(process.env.LOCALAPPDATA, "LanMirror", "Viewer"),
    "--no-first-run",
    "--disable-background-mode",
  ], { stdio: "ignore" });
  child.once("error", () => console.log("Open the viewer address above in your browser."));
  child.unref();
}

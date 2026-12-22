import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { localServer } from "./support/local-server.js";

test("AirPlay is the only mode and the Windows Start button manages the session", { timeout: 25_000 }, async (t) => {
  let events;
  let stops = 0;
  const { viewerOrigin } = await localServer(t, {
    qr: false,
    airplayReceiver: {
      start(callbacks) {
        events = callbacks;
        return { pin: "4821", ready: Promise.resolve(), stop() { stops++; } };
      },
    },
  });
  const browser = await chromium.launch({ channel: process.env.LAN_MIRROR_BROWSER ?? "chrome", headless: true });
  t.after(() => browser.close());
  const viewer = await browser.newPage();
  await viewer.goto(viewerOrigin);
  assert.equal(await viewer.getByRole("link", { name: "Browser", exact: true }).count(), 0);
  await viewer.getByRole("button", { name: "Start AirPlay" }).click();
  await viewer.getByText("4821", { exact: true }).waitFor();
  assert.equal(await viewer.locator("#qr-panel").isHidden(), true);
  events.onMirroring(true);
  await viewer.getByRole("button", { name: "Set up Bluetooth control" }).waitFor();
  await viewer.getByRole("button", { name: "End session" }).click();
  assert.equal(await viewer.locator("#status").textContent(), "Session ended");
  assert.equal(stops, 1);
});

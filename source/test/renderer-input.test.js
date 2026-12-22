import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { createAirPlayControl } from "../src/server/airplay-control.js";
import { createRendererInput, parseRendererInput } from "../src/server/renderer-input.js";

test("accepts only bounded native renderer events", () => {
  assert.deepEqual(parseRendererInput("LAN_MIRROR_INPUT button 0 32767 1 1"), {
    type: "button", x: 0, y: 32767, button: 1, down: true,
  });
  assert.deepEqual(parseRendererInput("LAN_MIRROR_INPUT key 163 0"), {
    type: "key", key: 163, down: false,
  });
  for (const line of [
    "LAN_MIRROR_INPUT move -1 0 0",
    "LAN_MIRROR_INPUT move 0 32768 0",
    "LAN_MIRROR_INPUT move 1 2 8",
    "LAN_MIRROR_INPUT button 1 1 4 1",
    "LAN_MIRROR_INPUT key 65 2",
    "LAN_MIRROR_INPUT wheel 1 1 9",
    "LAN_MIRROR_INPUT touch-up 1 32768",
    "LAN_MIRROR_INPUT touch-down 4 5 6",
    "LAN_MIRROR_INPUT release extra",
    "unexpected LAN_MIRROR_INPUT release",
  ]) assert.equal(parseRendererInput(line), undefined, line);
});

test("replaces pending movement, sends current click coordinates, and releases a drag outside the image", async () => {
  const reports = [];
  const input = createRendererInput((report) => reports.push(report));
  const move = (x) => input.receive({ type: "move", x, y: 20, buttons: 0 });
  move(10);
  move(20);
  move(30);
  assert.deepEqual(reports.map(({ x }) => x), [10]);
  await delay(12);
  input.motionComplete();
  assert.deepEqual(reports.map(({ x }) => x), [10, 30]);
  move(40);
  input.receive({ type: "button", x: 50, y: 20, button: 1, down: true });
  input.motionComplete();
  input.receive({ type: "release-button", button: 1 });
  assert.deepEqual(reports.map(({ x, buttons }) => [x, buttons]), [[10, 0], [30, 0], [50, 1], [50, 0]]);
});

test("native reports require the selected Bluetooth session and release keys on focus loss", () => {
  const reports = [];
  let callbacks;
  const control = createAirPlayControl({
    start(events) {
      callbacks = events;
      return { send(report) { reports.push(report); }, stop() {} };
    },
  }, () => {}, true);
  const key = { type: "key", key: 65, down: true };
  control.rendererInput(key);
  control.receive({ type: "bluetooth-start" });
  callbacks.onStatus("paired");
  control.rendererInput(key);
  control.receive({ type: "bluetooth-select" });
  callbacks.onStatus("active");
  control.receive({ type: "bluetooth-input", report: { kind: "keyboard", modifiers: 0, keys: [5] } });
  control.rendererInput(key);
  control.rendererInput({ type: "release" });
  control.rendererInput({ type: "key", key: 66, down: true });
  control.stop();
  control.rendererInput(key);
  assert.deepEqual(reports, [
    "select",
    JSON.stringify({ kind: "keyboard", modifiers: 0, keys: [4] }),
    "release",
    JSON.stringify({ kind: "keyboard", modifiers: 0, keys: [5] }),
  ]);
});

test("the release carries the end of a quick drag even if movement is still pending", () => {
  const reports = [];
  const input = createRendererInput((report) => reports.push(report));
  input.receive({ type: "move", x: 1000, y: 2000, buttons: 0 });
  input.receive({ type: "button", x: 1000, y: 2000, button: 1, down: true });
  input.receive({ type: "move", x: 8000, y: 2300, buttons: 1 });
  input.receive({ type: "button", x: 11000, y: 2500, button: 1, down: false });
  input.motionComplete();
  assert.deepEqual(reports.map(({ x, y, buttons }) => [x, y, buttons]), [
    [1000, 2000, 0],
    [1000, 2000, 1],
    [11000, 2500, 0],
  ]);
});

test("F7 and F8 request a single page swipe when the pointer button is up", () => {
  const reports = [];
  const input = createRendererInput((report) => reports.push(report));
  const key = (code, down) => input.receive({ type: "key", key: code, down });
  key(118, true);
  key(119, true);
  input.swipeComplete();
  key(118, false);
  key(119, true);
  assert.deepEqual(reports, [
    { kind: "swipe-page", direction: -1 },
    { kind: "swipe-page", direction: 1 },
  ]);
});

test("a finger swipe waits for movement and preserves the last contact position", () => {
  const reports = [];
  const input = createRendererInput((report) => reports.push(report));
  const contact = (type, x) => input.receive(parseRendererInput("LAN_MIRROR_INPUT " + type + " " + x + " 4000"));
  contact("touch-down", 18000);
  contact("touch-move", 17900);
  assert.equal(reports.length, 0);
  contact("touch-move", 16000);
  contact("touch-move", 12000);
  contact("touch-up", 7500);
  input.motionComplete();
  assert.deepEqual(reports.map(({ x, buttons, touch }) => [x, buttons, touch ?? false]), [
    [18000, 1, true],
    [16000, 1, false],
    [7500, 0, false],
  ]);
});

test("a stationary touchscreen tap clicks once and a cancelled contact does not click", () => {
  const reports = [];
  const input = createRendererInput((report) => reports.push(report));
  input.receive({ type: "touch-down", x: 11000, y: 12000 });
  input.receive({ type: "touch-cancel" });
  input.receive({ type: "touch-up", x: 11050, y: 12050 });
  assert.equal(reports.length, 0);
  input.receive({ type: "touch-down", x: 13000, y: 11000 });
  input.receive({ type: "touch-up", x: 13050, y: 11050 });
  assert.deepEqual(reports.map(({ x, y, buttons }) => [x, y, buttons]), [
    [13000, 11000, 1],
    [13000, 11000, 0],
  ]);
});

test("a very fast touchscreen swipe can start and finish between move events", () => {
  const reports = [];
  const input = createRendererInput((report) => reports.push(report));
  input.receive({ type: "touch-down", x: 21000, y: 22000 });
  input.receive({ type: "touch-up", x: 11000, y: 22100 });
  assert.deepEqual(reports.map(({ x, buttons }) => [x, buttons]), [[21000, 1], [11000, 0]]);
});

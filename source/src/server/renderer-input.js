const POSITION_MAX = 32767;
const PREFIX = "LAN_MIRROR_INPUT ";
const MOTION_INTERVAL_MS = 8;
const TOUCH_DRAG_THRESHOLD = 420;
const TOUCH_POSITION_EVENTS = new Set(["touch-down", "touch-move", "touch-up"]);
const PAGE_SWIPE_KEYS = new Map([[118, -1], [119, 1]]); // F7 and F8

export function parseRendererInput(line) {
  if (line.length > 64 || !line.startsWith(PREFIX)) return undefined;
  const [type, ...fields] = line.slice(PREFIX.length).split(" ");
  if (fields.some((field) => !/^-?\d{1,5}$/.test(field))) return undefined;
  const [x, y, value, edge] = fields.map(Number);
  if (["release", "leave", "touch-cancel"].includes(type) && fields.length === 0) return { type };
  if (type === "release-button" && fields.length === 1 && within(x, 1, 3)) return { type, button: x };
  if (type === "key" && fields.length === 2 && within(x, 1, 255) && within(y, 0, 1)) {
    return { type, key: x, down: y === 1 };
  }
  if (!within(x, 0, POSITION_MAX) || !within(y, 0, POSITION_MAX)) return undefined;
  if (TOUCH_POSITION_EVENTS.has(type) && fields.length === 2) return { type, x, y };
  if (type === "move" && fields.length === 3 && within(value, 0, 7)) return { type, x, y, buttons: value };
  if (type === "button" && fields.length === 4 && within(value, 1, 3) && within(edge, 0, 1)) {
    return { type, x, y, button: value, down: edge === 1 };
  }
  if (type === "wheel" && fields.length === 3 && within(value, -8, 8) && value !== 0) {
    return { type, x, y, wheel: value };
  }
  return undefined;
}

function within(value, min, max) {
  return value >= min && value <= max;
}

const virtualKeyUsages = new Map([
  [8, 42], [9, 43], [13, 40], [20, 57], [27, 41], [32, 44], [33, 75], [34, 78],
  [35, 77], [36, 74], [37, 80], [38, 82], [39, 79], [40, 81], [45, 73], [46, 76],
  [48, 39], [186, 51], [187, 46], [188, 54], [189, 45], [190, 55], [191, 56],
  [192, 53], [219, 47], [220, 49], [221, 48], [222, 52], [226, 100],
]);
const virtualKeyModifiers = new Map([[160, 2], [161, 32], [162, 1], [163, 16]]);

export function createRendererInput(send) {
  const keys = new Map();
  let modifiers = 0;
  let buttons = 0;
  let position;
  let nextMotion;
  let motionInFlight = false;
  let lastMotion = -Infinity;
  let motionTimer;
  let swipeInFlight = false;
  let touch;

  function reset() {
    keys.clear();
    modifiers = buttons = 0;
    position = nextMotion = undefined;
    touch = undefined;
    clearTimeout(motionTimer);
    motionTimer = undefined;
  }

  function motionComplete() {
    motionInFlight = false;
    sendMotion();
  }

  function sendMotion() {
    if (motionInFlight || motionTimer || !nextMotion) return;
    const delay = MOTION_INTERVAL_MS - (performance.now() - lastMotion);
    if (delay > 0) {
      motionTimer = setTimeout(() => {
        motionTimer = undefined;
        sendMotion();
      }, Math.ceil(delay));
      return;
    }
    const report = nextMotion;
    nextMotion = undefined;
    motionInFlight = true;
    lastMotion = performance.now();
    send({ ...report, motion: true });
  }

  function keyboard({ key, down }) {
    const swipeDirection = PAGE_SWIPE_KEYS.get(key);
    if (swipeDirection) {
      if (down && buttons === 0 && !touch && !swipeInFlight) {
        nextMotion = undefined;
        swipeInFlight = true;
        send({ kind: "swipe-page", direction: swipeDirection });
      }
      return;
    }
    const modifier = virtualKeyModifiers.get(key);
    if (modifier) {
      modifiers = down ? modifiers | modifier : modifiers & ~modifier;
    } else {
      const usage = key >= 65 && key <= 90 ? key - 61
        : key >= 49 && key <= 57 ? key - 19 : virtualKeyUsages.get(key);
      if (!usage) return;
      if (down) keys.set(key, usage);
      else keys.delete(key);
    }
    send({ kind: "keyboard", modifiers, keys: [...keys.values()].slice(0, 6) });
  }

  function receive(event) {
    if (event.type === "release") {
      reset();
      send("release");
      return;
    }
    if (event.type === "key") {
      keyboard(event);
      return;
    }
    if (event.type === "touch-cancel" || TOUCH_POSITION_EVENTS.has(event.type)) {
      receiveTouch(event);
      return;
    }
    if (!touch) receivePointer(event);
  }

  function receiveTouch({ type, x, y }) {
    if (type === "touch-down") {
      if (!touch && buttons === 0 && !swipeInFlight) {
        nextMotion = undefined;
        touch = { x, y, dragging: false };
      }
      return;
    }
    if (!touch) return;
    if (type === "touch-cancel") {
      if (touch.dragging) receivePointer({ type: "release-button", button: 1 });
      touch = undefined;
      return;
    }

    const distance = Math.max(Math.abs(x - touch.x), Math.abs(y - touch.y));
    if (!touch.dragging && distance >= TOUCH_DRAG_THRESHOLD) {
      receivePointer({ type: "button", x: touch.x, y: touch.y, button: 1, down: true, touch: true });
      touch.dragging = true;
    }
    if (type === "touch-move") {
      if (touch.dragging) receivePointer({ type: "move", x, y, buttons: 1 });
      return;
    }
    if (!touch.dragging) {
      x = touch.x;
      y = touch.y;
      receivePointer({ type: "button", x, y, button: 1, down: true, touch: true });
    }
    receivePointer({ type: "button", x, y, button: 1, down: false });
    touch = undefined;
  }

  function receivePointer(event) {
    if (event.type === "leave" || event.type === "release-button") {
      nextMotion = undefined;
      const remaining = event.type === "leave" ? 0 : buttons & ~(1 << (event.button - 1));
      if (buttons !== remaining && position) {
        buttons = remaining;
        send({ kind: "absolute", ...position, buttons, wheel: 0 });
      }
      return;
    }

    position = { x: event.x, y: event.y };
    const previousButtons = buttons;
    if (event.type === "button") {
      const mask = 1 << (event.button - 1);
      buttons = event.down ? buttons | mask : buttons & ~mask;
    }
    // Only a press inside the video starts a drag. A move may recover a missed release.
    if (event.type === "move") buttons &= event.buttons;
    const report = { kind: "absolute", ...position, buttons, wheel: event.wheel ?? 0 };
    if (event.touch) report.touch = true;
    if (event.type === "move" && previousButtons === buttons) {
      nextMotion = report;
      sendMotion();
    } else {
      // Every edge carries its own coordinates, so stale hover or drag samples can be discarded.
      nextMotion = undefined;
      send(report);
    }
  }

  return {
    receive,
    motionComplete,
    swipeComplete() { swipeInFlight = false; },
    clear() {
      reset();
      motionInFlight = false;
      swipeInFlight = false;
    },
  };
}

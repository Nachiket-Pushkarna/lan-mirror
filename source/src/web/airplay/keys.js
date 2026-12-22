const modifiers = new Map([
  ["ControlLeft", 1], ["ShiftLeft", 2], ["AltLeft", 4], ["MetaLeft", 8],
  ["ControlRight", 16], ["ShiftRight", 32], ["AltRight", 64], ["MetaRight", 128],
]);

const usages = new Map([
  ["Enter", 40], ["Backspace", 42], ["Space", 44], ["Minus", 45], ["Equal", 46],
  ["BracketLeft", 47], ["BracketRight", 48], ["Backslash", 49], ["Semicolon", 51],
  ["Quote", 52], ["Backquote", 53], ["Comma", 54], ["Period", 55], ["Slash", 56],
  ["Delete", 76], ["ArrowRight", 79], ["ArrowLeft", 80], ["ArrowDown", 81], ["ArrowUp", 82],
  ["Digit0", 39],
]);

export function makeKeyboardState() {
  const pressed = new Map();
  let activeModifiers = 0;
  return {
    update(event, down) {
      const modifier = modifiers.get(event.code);
      if (modifier) {
        activeModifiers = down ? activeModifiers | modifier : activeModifiers & ~modifier;
      } else {
        const usage = getUsage(event.code);
        if (!usage) return null;
        if (down) pressed.set(event.code, usage);
        else pressed.delete(event.code);
      }
      return { kind: "keyboard", modifiers: activeModifiers, keys: [...pressed.values()].slice(0, 6) };
    },
    clear() {
      activeModifiers = 0;
      pressed.clear();
    },
  };
}

function getUsage(code) {
  if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3) - 61;
  if (/^Digit[1-9]$/.test(code)) return Number(code[5]) + 29;
  return usages.get(code);
}

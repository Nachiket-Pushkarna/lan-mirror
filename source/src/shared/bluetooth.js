export const BluetoothMessage = Object.freeze({
  START: "bluetooth-start",
  SELECT: "bluetooth-select",
  STOP: "bluetooth-stop",
  RELEASE: "bluetooth-release",
  INPUT: "bluetooth-input",
  STATUS: "bluetooth-status",
});

export const BluetoothStatus = Object.freeze({
  STARTING: "starting",
  WAITING: "waiting",
  PAIRED: "paired",
  MULTIPLE: "multiple",
  ACTIVE: "active",
  STOPPED: "stopped",
  ERROR: "error",
});

export const AIRPLAY_SIGNAL_PATH = "/airplay-signal";
export const AIRPLAY_PHONE_PATH = "/airplay-phone";
export const AIRPLAY_RECEIVER_NAME = "LAN Mirror AirPlay";
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export const MessageType = Object.freeze({
  VIEWER_READY: "viewer-ready",
  START_AIRPLAY: "start-airplay",
  PAIRING: "pairing",
  JOIN: "join",
  PAIRED: "paired",
  AIRPLAY_READY: "airplay-ready",
  AIRPLAY_STREAM: "airplay-stream",
  END: "end",
});

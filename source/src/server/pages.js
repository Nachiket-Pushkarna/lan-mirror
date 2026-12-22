import { readFileSync } from "node:fs";
import { AIRPLAY_PHONE_PATH, AIRPLAY_SIGNAL_PATH } from "../shared/protocol.js";

const SHARED_ROUTES = new Map([
  ["/style.css", ["web/style.css", "text/css; charset=utf-8"]],
  ["/shared/protocol.js", ["shared/protocol.js", "text/javascript; charset=utf-8"]],
  ["/common/signal.js", ["web/common/signal.js", "text/javascript; charset=utf-8"]],
]);

const VIEWER_ROUTES = new Map([
  ...SHARED_ROUTES,
  ["/", ["web/airplay/viewer.html", "text/html; charset=utf-8"]],
  ["/airplay", ["web/airplay/viewer.html", "text/html; charset=utf-8"]],
  ["/airplay/viewer.js", ["web/airplay/viewer.js", "text/javascript; charset=utf-8"]],
  ["/airplay/control.js", ["web/airplay/control.js", "text/javascript; charset=utf-8"]],
  ["/airplay/keys.js", ["web/airplay/keys.js", "text/javascript; charset=utf-8"]],
  ["/shared/bluetooth.js", ["shared/bluetooth.js", "text/javascript; charset=utf-8"]],
]);

const PHONE_ROUTES = new Map([
  ...SHARED_ROUTES,
  [AIRPLAY_PHONE_PATH, ["web/airplay/phone.html", "text/html; charset=utf-8"]],
  ["/airplay/phone.js", ["web/airplay/phone.js", "text/javascript; charset=utf-8"]],
]);

export function servePages(origin, role) {
  const { host, protocol } = new URL(origin);
  const socketOrigin = `${protocol === "https:" ? "wss:" : "ws:"}//${host}`;
  const headers = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": [
      "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
      `connect-src ${socketOrigin}${AIRPLAY_SIGNAL_PATH}`,
      "frame-ancestors 'none'",
      "base-uri 'none'", "form-action 'none'",
    ].join("; "),
    "Permissions-Policy": "camera=(), microphone=(), display-capture=()",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
  const routes = role === "viewer" ? VIEWER_ROUTES : PHONE_ROUTES;
  const assets = new Map([...routes].map(([path, [file, contentType]]) => [
    path, { content: readFileSync(new URL(`../${file}`, import.meta.url)), contentType },
  ]));

  return (request, response) => {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    if (request.headers.host !== host) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end("Method not allowed");
      return;
    }

    const asset = assets.get(request.url);
    if (!asset) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": asset.contentType,
      "Content-Length": asset.content.length,
    }).end(request.method === "GET" ? asset.content : undefined);
  };
}

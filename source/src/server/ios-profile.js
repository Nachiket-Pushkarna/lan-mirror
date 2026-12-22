import { randomUUID } from "node:crypto";

export function makeIosCertificateProfile(authority) {
  const identifier = `local.lan-mirror.root.${authority.fingerprint256.replaceAll(":", "").toLowerCase()}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadIdentifier</key>
  <string>${identifier}</string>
  <key>PayloadUUID</key>
  <string>${randomUUID()}</string>
  <key>PayloadDisplayName</key>
  <string>LAN Mirror Local Certificate</string>
  <key>PayloadDescription</key>
  <string>Installs the public root certificate generated on your Windows laptop for LAN Mirror.</string>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>
      <string>com.apple.security.root</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>${identifier}.certificate</string>
      <key>PayloadUUID</key>
      <string>${randomUUID()}</string>
      <key>PayloadDisplayName</key>
      <string>LAN Mirror Local Root</string>
      <key>PayloadCertificateFileName</key>
      <string>Lan Mirror Root.cer</string>
      <key>PayloadContent</key>
      <data>${authority.raw.toString("base64")}</data>
    </dict>
  </array>
</dict>
</plist>
`;
}

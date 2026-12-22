import { execFileSync } from "node:child_process";
import { createPrivateKey, randomBytes, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { makeIosCertificateProfile } from "./ios-profile.js";

const REVIEW_BEFORE_EXPIRY_MS = 7 * 24 * 60 * 60_000;

export function prepareTls(host, directory = join(process.env.LOCALAPPDATA ?? homedir(), "LanMirror")) {
  if (!isIPv4(host)) throw new Error("TLS setup requires an IPv4 address.");
  mkdirSync(directory, { recursive: true, mode: 0o700 });

  const rootCert = join(directory, "lan-mirror-root.pem");
  const rootKey = join(directory, "lan-mirror-root-key.pem");
  const certificatePath = join(directory, "Lan Mirror Root.cer");
  const profilePath = join(directory, "Lan Mirror iPhone Setup.mobileconfig");
  const hostCert = join(directory, `server-${host}.pem`);
  const hostKey = join(directory, `server-${host}-key.pem`);

  if (!existsSync(rootCert) && !existsSync(rootKey)) {
    const label = `Lan Mirror Local Root ${randomBytes(4).toString("hex")}`;
    openssl([
      "req", "-x509", "-newkey", "rsa:3072", "-nodes", "-sha256", "-days", "1825",
      "-subj", `/CN=${label}`,
      "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
      "-addext", "keyUsage=critical,keyCertSign,cRLSign",
      "-keyout", rootKey, "-out", rootCert,
    ]);
  }
  if (!existsSync(rootCert) || !existsSync(rootKey)) {
    throw new Error(`The local TLS root is incomplete. Move ${directory} aside and restart to create a new one.`);
  }
  const authority = new X509Certificate(readFileSync(rootCert));
  if (Date.parse(authority.validTo) - Date.now() < REVIEW_BEFORE_EXPIRY_MS) {
    throw new Error(`The local TLS root is expiring. Move ${directory} aside and restart to create a new one.`);
  }
  writeFileSync(certificatePath, authority.raw);
  writeFileSync(profilePath, makeIosCertificateProfile(authority));

  const serverCertificate = existsSync(hostCert) && new X509Certificate(readFileSync(hostCert));
  if (!existsSync(hostKey) || !serverCertificate || !serverCertificate.verify(authority.publicKey) ||
      !serverCertificate.checkPrivateKey(createPrivateKey(readFileSync(hostKey))) ||
      !serverCertificate.checkIP(host) || Date.parse(serverCertificate.validTo) - Date.now() < REVIEW_BEFORE_EXPIRY_MS) {
    issueHostCertificate({ directory, host, hostCert, hostKey, rootCert, rootKey });
  }
  return {
    key: readFileSync(hostKey),
    cert: readFileSync(hostCert),
    certificatePath,
    profilePath,
    fingerprint: authority.fingerprint256,
  };
}

function issueHostCertificate({ directory, host, hostCert, hostKey, rootCert, rootKey }) {
  const suffix = randomBytes(8).toString("hex");
  const request = join(directory, `server-${suffix}.csr`);
  const extensions = join(directory, `server-${suffix}.cnf`);
  const newKey = join(directory, `server-${suffix}-key.tmp`);
  const newCert = join(directory, `server-${suffix}-cert.tmp`);
  try {
    writeFileSync(extensions, [
      "basicConstraints=critical,CA:FALSE",
      "keyUsage=critical,digitalSignature,keyEncipherment",
      "extendedKeyUsage=serverAuth",
      `subjectAltName=IP:${host}`,
      "subjectKeyIdentifier=hash",
      "authorityKeyIdentifier=keyid,issuer",
      "",
    ].join("\n"));
    openssl([
      "req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-subj", `/CN=${host}`,
      "-keyout", newKey, "-out", request,
    ]);
    openssl([
      "x509", "-req", "-in", request, "-CA", rootCert, "-CAkey", rootKey,
      "-set_serial", `0x${suffix}`, "-days", "180", "-sha256", "-extfile", extensions, "-out", newCert,
    ]);
    renameSync(newKey, hostKey);
    renameSync(newCert, hostCert);
  } finally {
    for (const file of [request, extensions, newKey, newCert]) rmSync(file, { force: true });
  }
}

function openssl(args) {
  const gitOpenSsl = join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "usr", "bin", "openssl.exe");
  const executable = process.env.LAN_MIRROR_OPENSSL ??
    (process.platform === "win32" && existsSync(gitOpenSsl) ? gitOpenSsl : "openssl");
  try {
    execFileSync(executable, args, {
      windowsHide: true,
      env: { ...process.env, MSYS2_ARG_CONV_EXCL: "*" },
      stdio: "pipe",
    });
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("Install Git for Windows or set LAN_MIRROR_OPENSSL to the path of an OpenSSL executable.");
    }
    throw new Error(`OpenSSL could not provision local HTTPS. ${error.stderr?.toString().trim() ?? error.message}`);
  }
}

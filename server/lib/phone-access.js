/**
 * @file Pairing state for the phone port: the one-time code shown on this
 * machine and the devices that exchanged a code for a long-lived cookie.
 * Only a SHA-256 hash of a device's secret is stored, never the secret.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const CODE_TTL_MS = 5 * 60 * 1000;
const CODE_LENGTH = 8;
/** No 0/O, 1/I/L: the code is also typed by hand. 31^8 is about 2^39.6. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Wrong guesses a code survives. Guessing is hopeless long before this. */
const MAX_ATTEMPTS = 5;
const DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DEVICES = 10;
const LAST_SEEN_STEP_MS = 5 * 60 * 1000;
/** `__Host-` makes the browser refuse the cookie unless Secure, host-only and Path=/. */
const COOKIE_NAME = "__Host-am_phone";
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const sha256 = (value) => crypto.createHash("sha256").update(value).digest();

function sameHash(a, b) {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const normalizeCode = (value) =>
  typeof value === "string" && value.length <= 32
    ? value.toUpperCase().replace(/[^A-Z0-9]/g, "")
    : "";

/** A short label from the User-Agent; the raw header is never stored. */
function deviceName(userAgent) {
  const ua = String(userAgent || "");
  for (const [pattern, name] of [
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Macintosh/, "Mac"],
    [/Windows/, "Windows"],
    [/Linux/, "Linux"],
  ]) {
    if (pattern.test(ua)) return name;
  }
  return "?";
}

function readCookie(header, name = COOKIE_NAME) {
  for (const part of String(header || "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

function isDevice(d) {
  return (
    d !== null &&
    typeof d === "object" &&
    typeof d.id === "string" &&
    typeof d.name === "string" &&
    /^[0-9a-f]{64}$/.test(d.hash) &&
    Number.isFinite(d.createdAt) &&
    Number.isFinite(d.expiresAt)
  );
}

/**
 * @param {object} options
 * @param {string} options.file where paired devices are kept (mode 0600)
 * @param {() => number} [options.now]
 */
function createPhoneAccess({ file, now = Date.now }) {
  let devices = load();
  let pending = null; // { hash, expiresAt, attempts }
  let unsaved = false;
  const revokeListeners = new Set();

  function load() {
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
    try {
      const saved = JSON.parse(text);
      return Array.isArray(saved?.devices) ? saved.devices.filter(isDevice) : [];
    } catch {
      return []; // damaged file: nobody is paired
    }
  }

  function save(next) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({ devices: next }, null, 2), { mode: 0o600 });
    fs.renameSync(temp, file);
    devices = next;
    unsaved = false;
  }

  const live = () => devices.filter((d) => d.expiresAt > now());
  const describe = ({ hash: _hash, ...rest }) => rest;

  return {
    /** A new code replaces the previous one. */
    createCode() {
      let code = "";
      while (code.length < CODE_LENGTH) code += CODE_ALPHABET[crypto.randomInt(31)];
      const expiresAt = now() + CODE_TTL_MS;
      pending = { hash: sha256(code), expiresAt, attempts: 0 };
      return { code, expiresAt };
    },

    /** @returns {{ secret: string, device: object } | null} null for any wrong, used or old code */
    pair(input, userAgent) {
      if (!pending || pending.expiresAt <= now()) {
        pending = null;
        return null;
      }
      if (!sameHash(sha256(normalizeCode(input)), pending.hash)) {
        pending.attempts += 1;
        if (pending.attempts >= MAX_ATTEMPTS) pending = null;
        return null;
      }
      pending = null;
      const secret = crypto.randomBytes(32).toString("base64url");
      const device = {
        id: crypto.randomUUID(),
        name: deviceName(userAgent),
        hash: sha256(secret).toString("hex"),
        createdAt: now(),
        expiresAt: now() + DEVICE_TTL_MS,
        lastSeenAt: now(),
      };
      const kept = live().slice(-(MAX_DEVICES - 1));
      const dropped = devices.filter((d) => !kept.includes(d));
      save([...kept, device]);
      for (const d of dropped) revokeListeners.forEach((fn) => fn(d.id));
      return { secret, device: describe(device) };
    },

    /** The paired device behind a Cookie header, or null. */
    authenticate(cookieHeader) {
      const secret = readCookie(cookieHeader);
      if (!secret || !SECRET_PATTERN.test(secret)) return null;
      const hash = sha256(secret);
      let found = null;
      for (const d of live()) if (sameHash(Buffer.from(d.hash, "hex"), hash)) found = d;
      if (!found) return null;
      if (now() - (found.lastSeenAt || 0) > LAST_SEEN_STEP_MS) {
        try {
          save(devices.map((d) => (d.id === found.id ? { ...d, lastSeenAt: now() } : d)));
        } catch {
          /* "last seen" is only informative: a full disk must not lock the phone out */
        }
      }
      return describe(found);
    },

    isPaired: (id) => live().some((d) => d.id === id),
    list: () => live().map(describe),

    /** Takes effect at once, even when the file cannot be written (that still throws). */
    revoke(id) {
      if (!unsaved && !devices.some((d) => d.id === id)) return false;
      unsaved = true;
      devices = devices.filter((d) => d.id !== id);
      revokeListeners.forEach((fn) => fn(id));
      save(devices);
      return true;
    },

    onRevoke(fn) {
      revokeListeners.add(fn);
      return () => revokeListeners.delete(fn);
    },
  };
}

module.exports = {
  COOKIE_NAME,
  CODE_TTL_MS,
  DEVICE_TTL_MS,
  MAX_ATTEMPTS,
  MAX_DEVICES,
  createPhoneAccess,
  deviceName,
  readCookie,
};

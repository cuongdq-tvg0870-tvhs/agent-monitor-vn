/**
 * @file Settings of the optional phone port, and the pairing state both ports
 * share. Off unless DASHBOARD_PHONE_PORT is set.
 */

const path = require("node:path");
const { getDataDir } = require("./claude-home");
const { createPhoneAccess } = require("./phone-access");

function phonePort(env = process.env) {
  const raw = (env.DASHBOARD_PHONE_PORT || "").trim();
  if (!raw) return null;
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    throw new Error("DASHBOARD_PHONE_PORT must be a port number");
  }
  return port;
}

/** The https origin a phone uses to reach the port, or null when unknown or unusable. */
function phoneOrigin(env = process.env) {
  try {
    const url = new URL((env.DASHBOARD_PHONE_URL || "").trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

let failed = false;
/** The port could not be opened: pairing would lead a phone nowhere. */
function markPhoneFailed() {
  failed = true;
}
const phoneEnabled = () => !failed && phonePort() !== null;

let access = null;
function getPhoneAccess() {
  if (!access) access = createPhoneAccess({ file: path.join(getDataDir(), "phone-devices.json") });
  return access;
}

module.exports = { phonePort, phoneEnabled, markPhoneFailed, phoneOrigin, getPhoneAccess };

/**
 * @file /api/phone on the MAIN port: create pairing codes, list and disconnect
 * phones. The phone port never mounts this router (see server/phone-server.js),
 * so a paired phone cannot pair another one.
 */

const { Router } = require("express");
const { hostnameOf, isLoopbackHostname } = require("../lib/security");
const { getPhoneAccess, phoneEnabled, phoneOrigin } = require("../lib/phone-config");

const router = Router();
const LOCAL_ADDRESS = /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/;

/** Only a page or tool on this very machine, even when the main port is bound wider. */
router.use((req, res, next) => {
  const origin = req.headers.origin;
  let local =
    LOCAL_ADDRESS.test(req.socket.remoteAddress || "") &&
    isLoopbackHostname(hostnameOf(req.headers.host));
  if (local && origin !== undefined) {
    try {
      local = isLoopbackHostname(new URL(origin).hostname);
    } catch {
      local = false;
    }
  }
  if (!local) {
    return res
      .status(403)
      .json({ error: { code: "LOCAL_ONLY", message: "only available on this machine" } });
  }
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/status", (_req, res) => {
  const enabled = phoneEnabled();
  res.json({
    enabled,
    url: enabled ? phoneOrigin() : null,
    devices: enabled ? getPhoneAccess().list() : [],
  });
});

router.post("/codes", (_req, res) => {
  const origin = phoneOrigin();
  if (!phoneEnabled() || !origin) {
    return res
      .status(409)
      .json({ error: { code: "PHONE_DISABLED", message: "phone access is not set up" } });
  }
  const { code, expiresAt } = getPhoneAccess().createCode();
  // The code sits in the fragment: browsers never send it, so no log or proxy sees it.
  res.status(201).json({
    code: `${code.slice(0, 4)}-${code.slice(4)}`,
    pairUrl: `${origin}/#pair=${code}`,
    expiresAt,
  });
});

router.delete("/devices/:id", (req, res) => {
  if (!phoneEnabled() || !getPhoneAccess().revoke(req.params.id)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Device not found" } });
  }
  res.status(204).end();
});

module.exports = router;

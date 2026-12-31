/**
 * @file Pairing codes and paired devices (server/lib/phone-access.js).
 */

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  COOKIE_NAME,
  CODE_TTL_MS,
  DEVICE_TTL_MS,
  MAX_ATTEMPTS,
  MAX_DEVICES,
  createPhoneAccess,
} = require("../lib/phone-access");

function setup() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ccam-phone-")), "devices.json");
  const clock = { now: 1_000_000 };
  const open = () => createPhoneAccess({ file, now: () => clock.now });
  return { file, clock, open, access: open() };
}
const cookie = (secret) => `other=1; ${COOKIE_NAME}=${secret}`;

describe("phone access", () => {
  it("pairs once per code, forgiving case and dashes", () => {
    const { access } = setup();
    const { code } = access.createCode();
    const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
    const paired = access.pair(typed, "Mozilla/5.0 (iPhone; CPU iPhone OS 18)");
    assert.equal(paired.device.name, "iPhone");
    assert.equal(paired.device.hash, undefined);
    assert.equal(access.authenticate(cookie(paired.secret)).id, paired.device.id);
    assert.equal(access.pair(code, ""), null);
  });

  it("drops a code when it expires, is replaced, or is guessed at too often", () => {
    const { access, clock } = setup();
    const old = access.createCode().code;
    clock.now += CODE_TTL_MS;
    assert.equal(access.pair(old, ""), null);

    const first = access.createCode().code;
    const second = access.createCode().code;
    assert.equal(access.pair(first, ""), null);
    assert.ok(access.pair(second, ""));

    const guessed = access.createCode().code;
    for (let i = 0; i < MAX_ATTEMPTS; i++) assert.equal(access.pair("0000-0000", ""), null);
    assert.equal(access.pair(guessed, ""), null);
    for (const junk of [undefined, null, 5, {}, "", "x".repeat(1000)]) {
      access.createCode();
      assert.equal(access.pair(junk, ""), null);
    }
  });

  it("stores only a hash, in a private file, and survives a restart", () => {
    const { access, file, open } = setup();
    const { secret } = access.pair(access.createCode().code, "");
    assert.ok(!fs.readFileSync(file, "utf8").includes(secret));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.ok(open().authenticate(cookie(secret)));
  });

  it("refuses expired, revoked and made-up cookies", () => {
    const { access, clock } = setup();
    const { secret, device } = access.pair(access.createCode().code, "");
    for (const bad of [undefined, "", cookie("x"), cookie("A".repeat(43)), `x${cookie(secret)}x`]) {
      assert.equal(access.authenticate(bad), null);
    }
    const revoked = [];
    access.onRevoke((id) => revoked.push(id));
    assert.equal(access.revoke(device.id), true);
    assert.equal(access.revoke(device.id), false);
    assert.deepEqual(revoked, [device.id]);
    assert.equal(access.authenticate(cookie(secret)), null);

    const other = access.pair(access.createCode().code, "");
    clock.now += DEVICE_TTL_MS;
    assert.equal(access.authenticate(cookie(other.secret)), null);
    assert.deepEqual(access.list(), []);
  });

  it("disconnects at once even when the file cannot be written", () => {
    const { access, file } = setup();
    const { secret, device } = access.pair(access.createCode().code, "");
    const revoked = [];
    access.onRevoke((id) => revoked.push(id));
    fs.rmSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(path.dirname(file), "not a folder");
    assert.throws(() => access.revoke(device.id));
    assert.deepEqual(revoked, [device.id]);
    assert.equal(access.authenticate(cookie(secret)), null);

    fs.rmSync(path.dirname(file));
    assert.equal(access.revoke(device.id), true, "a second try writes what failed");
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).devices, []);
  });

  it("keeps a bounded number of devices and tells the dropped one", () => {
    const { access } = setup();
    const revoked = [];
    access.onRevoke((id) => revoked.push(id));
    const all = Array.from({ length: MAX_DEVICES + 1 }, () =>
      access.pair(access.createCode().code, "")
    );
    assert.equal(access.list().length, MAX_DEVICES);
    assert.deepEqual(revoked, [all[0].device.id]);
    assert.equal(access.authenticate(cookie(all[0].secret)), null);
  });

  it("treats a damaged file as nobody paired", () => {
    const { file, open } = setup();
    for (const text of ["{", "null", '{"devices":[{"id":"a"},null]}']) {
      fs.writeFileSync(file, text);
      assert.deepEqual(open().list(), []);
    }
  });
});

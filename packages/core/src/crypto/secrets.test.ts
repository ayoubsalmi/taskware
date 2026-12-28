import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, redactSecrets } from "./secrets.js";
import { generateApiKey, hashApiKey, hashPassword, signSessionToken, verifyPassword, verifySessionToken } from "./auth.js";

describe("crypto/secrets", () => {
  it("encrypts and decrypts with AES-256-GCM", () => {
    const enc = encryptSecret("my-top-secret-token");
    assert.ok(enc.startsWith("v1:"));
    assert.notEqual(enc, "my-top-secret-token");
    assert.equal(decryptSecret(enc), "my-top-secret-token");
  });

  it("redacts nested and URL-encoded secrets", () => {
    const input = { auth: "Bearer secret_abc_123", nested: ["use secret_abc_123 now"] };
    assert.deepEqual(redactSecrets(input, ["secret_abc_123"]), {
      auth: "Bearer [REDACTED]",
      nested: ["use [REDACTED] now"],
    });
    const secret = "sk+secret/123=";
    assert.equal(
      redactSecrets(`https://api.test/?k=${encodeURIComponent(secret)}`, [secret]),
      "https://api.test/?k=[REDACTED]"
    );
  });

  it("hashes passwords and verifies signed session tokens", () => {
    const hash = hashPassword("s3cr3t!");
    assert.equal(verifyPassword("s3cr3t!", hash), true);
    assert.equal(verifyPassword("wrong", hash), false);

    const token = signSessionToken({ uid: "user-1", email: "admin@taskware.local", tv: 3 }, 60);
    const verified = verifySessionToken(token);
    assert.equal(verified?.uid, "user-1");
    assert.equal(verified?.email, "admin@taskware.local");
    assert.equal(verified?.tv, 3);
    assert.equal(verifySessionToken(token + "tamper"), null);

    const key = generateApiKey();
    assert.ok(key.rawKey.startsWith("tw_live_"));
    assert.equal(hashApiKey(key.rawKey), key.hash);
  });
});

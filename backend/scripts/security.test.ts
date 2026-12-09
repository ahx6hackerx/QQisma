import test from "node:test";
import assert from "node:assert/strict";

// 32 bytes, hex. getKey() reads the environment on each call, so the wrong-key
// test can swap it temporarily.
const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
process.env.TOTP_ENCRYPTION_KEY = KEY_A;

import {
  encryptSecret,
  decryptSecret,
  isEncrypted,
} from "../src/utils/secretBox";
import { generateSecret, generateCode, verifyCode } from "../src/utils/totp";

test("2FA secret round-trips through AES-256-GCM", () => {
  const secret = generateSecret();
  const stored = encryptSecret(secret);
  assert.equal(isEncrypted(stored), true);
  assert.equal(decryptSecret(stored), secret);
  assert.notEqual(stored, secret);
});

test("the same secret encrypts differently each time", () => {
  const secret = generateSecret();
  assert.notEqual(encryptSecret(secret), encryptSecret(secret));
});

test("a tampered ciphertext is rejected", () => {
  const stored = encryptSecret(generateSecret());
  const last = stored.slice(-2);
  const tampered = stored.slice(0, -2) + (last === "00" ? "01" : "00");
  assert.throws(() => decryptSecret(tampered));
});

test("a different key cannot decrypt the secret", () => {
  const stored = encryptSecret(generateSecret());
  process.env.TOTP_ENCRYPTION_KEY = KEY_B;
  try {
    assert.throws(() => decryptSecret(stored));
  } finally {
    process.env.TOTP_ENCRYPTION_KEY = KEY_A;
  }
});

test("legacy plaintext secrets still decrypt so accounts keep working", () => {
  const legacy = "JBSWY3DPEHPK3PXP";
  assert.equal(isEncrypted(legacy), false);
  assert.equal(decryptSecret(legacy), legacy);
});

test("a malformed encrypted value fails closed", () => {
  assert.throws(() => decryptSecret("v1:abc"));
});

test("an encrypted secret still produces valid TOTP codes", () => {
  const secret = generateSecret();
  const decrypted = decryptSecret(encryptSecret(secret));
  const code = generateCode(decrypted, 1_800_000_000_000);
  assert.equal(verifyCode(decrypted, code, 1_800_000_000_000), true);
});

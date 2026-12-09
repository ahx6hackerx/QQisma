// At-rest encryption for the TOTP second-factor secret. A database dump alone
// is then not enough to clone someone's authenticator: the key lives in the
// environment, not in the database.
//
// Format: v1:<iv hex>:<auth tag hex>:<ciphertext hex> (AES-256-GCM).
// A value without the v1: prefix is an old plaintext row; it is accepted once
// so existing accounts keep working, then re-encrypted on the next use.
import crypto from "crypto";

const PREFIX = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

export function getKey(): Buffer {
  const raw = (process.env.TOTP_ENCRYPTION_KEY ?? "").trim();
  if (!raw) {
    throw new Error(
      "TOTP_ENCRYPTION_KEY is not set. Generate one with: openssl rand -hex 32"
    );
  }
  const key = /^[0-9a-f]{64}$/i.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("TOTP_ENCRYPTION_KEY must be 32 bytes (64 hex characters).");
  }
  return key;
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(`${PREFIX}:`);
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    PREFIX,
    iv.toString("hex"),
    cipher.getAuthTag().toString("hex"),
    ciphertext.toString("hex"),
  ].join(":");
}

export function decryptSecret(stored: string): string {
  // Legacy plaintext row from before encryption was added.
  if (!isEncrypted(stored)) return stored;

  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Malformed encrypted 2FA secret.");
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

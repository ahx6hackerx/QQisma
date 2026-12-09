import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const isProduction = process.env.NODE_ENV === "production";

const jwtSecret = required("JWT_SECRET", isProduction ? undefined : "dev-only-insecure-secret-change-me");
if (isProduction && jwtSecret.length < 32) {
  throw new Error("JWT_SECRET is too short for production (need 32+ random characters). Generate with: openssl rand -hex 32");
}
// The value shipped in .env.example is public knowledge; anyone could mint
// tokens with it. Refuse to boot production on it rather than run insecurely.
if (isProduction && jwtSecret === "dev-only-insecure-secret-change-me") {
  throw new Error("JWT_SECRET is still the example value. Generate a real one with: openssl rand -hex 32");
}

// Key for encrypting the TOTP second-factor secret at rest. 32 bytes, either
// 64 hex characters or base64. Production refuses to boot without it, because
// starting with no key would either break every 2FA login or tempt a fallback
// to plaintext.
const totpEncryptionKey = (process.env.TOTP_ENCRYPTION_KEY ?? "").trim();
if (isProduction && !totpEncryptionKey) {
  throw new Error("TOTP_ENCRYPTION_KEY is required in production. Generate one with: openssl rand -hex 32");
}
if (totpEncryptionKey) {
  const bytes = /^[0-9a-f]{64}$/i.test(totpEncryptionKey)
    ? 32
    : Buffer.from(totpEncryptionKey, "base64").length;
  if (bytes !== 32) {
    throw new Error("TOTP_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).");
  }
}

// Comma-separated list of emails that have platform-admin rights.
// Decided from configuration only — never from the database or the API —
// so nobody can promote themselves to admin.
//
// A fresh development install should have an admin without any setup: the
// seeded owner is used when nothing is configured. Production never gets a
// fallback — an admin there must be an explicit, deliberate choice.
const DEV_ADMIN_FALLBACK = "mohammad@qisma.test";
const configuredAdminEmails = (process.env.ADMIN_EMAILS ?? process.env.ADMIN_EMAIL ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const adminEmails =
  configuredAdminEmails.length > 0
    ? configuredAdminEmails
    : isProduction
      ? []
      : [DEV_ADMIN_FALLBACK];

if (isProduction && adminEmails.length === 0) {
  console.warn("[config] ADMIN_EMAILS is empty — nobody can reach /admin on this deployment.");
}

export const env = {
  isProduction,
  adminEmails,
  // Some shells and hosts define PORT as an empty string, and Number("") is 0 —
  // which silently binds a random port and breaks every proxy in front of it.
  port: (() => {
    const parsed = Number(process.env.PORT);
    return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 4000;
  })(),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret,
  totpEncryptionKey,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:5173",
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM ?? "Qisma <no-reply@qisma.app>",
  },
};

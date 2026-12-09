// CLI for the one-time 2FA secret backfill.
//
//   npm run 2fa:backfill
//
// Requires DATABASE_URL and TOTP_ENCRYPTION_KEY in the environment (backend
// .env is loaded). Prints a summary; exits non-zero on failure so a deploy
// script can stop.
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { backfillTotpSecrets } from "../src/utils/secretBackfill";

async function main() {
  const db = new PrismaClient();
  try {
    const result = await backfillTotpSecrets(db);
    console.log(
      `[backfill] scanned ${result.scanned} 2FA secret(s): ` +
        `${result.reEncrypted} encrypted now, ${result.alreadyEncrypted} already encrypted.`
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`[backfill] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

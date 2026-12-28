import { closeDb } from "./client.js";
import { runMigrations } from "./migrate.js";
import { resetUserPassword } from "../services/users.js";

async function main() {
  const newPassword = process.env.NEW_PASSWORD || process.argv[2];
  const email = process.argv[3];
  if (!newPassword || newPassword.length < 12) {
    console.error("Usage: pnpm reset-password <new-password-min-12-chars> [email]");
    process.exit(1);
  }
  await runMigrations();
  const user = await resetUserPassword(newPassword, email);
  console.log(`Password reset for ${user.email}. All existing sessions have been revoked.`);
  await closeDb();
}

main().catch(async (err) => {
  console.error("Password reset failed:", err);
  await closeDb();
  process.exit(1);
});

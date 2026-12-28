import { isLocal } from "../../scripts/db-connection";
// These tests write and roll back, so they never run on the cloud database. For the cloud there is `npm run cloud:test`, which only reads.
process.loadEnvFile(".env.local");
if (process.env.DOCDESK_CLOUD || !isLocal(process.env.SUPABASE_DB_URL!) || !isLocal(process.env.NEXT_PUBLIC_SUPABASE_URL!)) {
  throw new Error("Database tests run only on the local database");
}

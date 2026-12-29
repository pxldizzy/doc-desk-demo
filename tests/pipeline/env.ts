import { isLocal } from "../../scripts/db-connection";
process.loadEnvFile(".env.local");
if (process.env.DOCDESK_CLOUD || !isLocal(process.env.SUPABASE_DB_URL!) || !isLocal(process.env.NEXT_PUBLIC_SUPABASE_URL!)) {
  throw new Error("These tests add and remove files, so they run only on the local database");
}
Object.assign(process.env, { DOCDESK_TEST: "1", DOCDESK_TEST_TODAY: "2026-12-28", DOCDESK_TEST_AI_TIMEOUT: "400", DOCDESK_TEST_MINUTE_LIMIT: "1000", DOCDESK_TEST_DAILY_LIMIT: "1000", DOCDESK_TEST_GUEST_LIMIT: "1000" });

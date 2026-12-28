// Puts the made-up measurement into the scope "test" of the local database, for browser tests of the Quality screen.
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
process.loadEnvFile(".env.local");
if (!["127.0.0.1", "localhost"].includes(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname)) throw new Error("Local database only");
Object.assign(process.env, { DOCDESK_TEST: "1", DOCDESK_TEST_AI: "http://127.0.0.1:3199" });
const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const vite = await createServer({ configFile: false, root: path(".."), logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null },
  resolve: { alias: { "@": path("../src"), "server-only": path("../node_modules/server-only/empty.js") } } });
try {
  const { loadMeasurement } = await vite.ssrLoadModule("/src/lib/benchmark/load.ts");
  const { placeholder } = await vite.ssrLoadModule("/tests/placeholder.ts");
  await loadMeasurement(placeholder());
} finally { await vite.close(); }

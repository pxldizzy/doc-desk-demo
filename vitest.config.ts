import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const resolve = { alias: { "@": path("./src"), "server-only": path("./node_modules/server-only/empty.js") } };
export default defineConfig({
  test: {
    projects: [
      { resolve, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      { resolve, test: { name: "db", include: ["tests/db/**/*.test.ts"], setupFiles: ["tests/db/env.ts"] } },
      { resolve, test: { name: "pipeline", include: ["tests/pipeline/**/*.test.ts"], setupFiles: ["tests/pipeline/env.ts"], fileParallelism: false, testTimeout: 20_000, hookTimeout: 20_000 } },
    ],
  },
});

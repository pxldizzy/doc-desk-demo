import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const resolve = { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } };
export default defineConfig({
  test: {
    projects: [
      { resolve, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      { resolve, test: { name: "db", include: ["tests/db/**/*.test.ts"], setupFiles: ["tests/db/env.ts"] } },
    ],
  },
});

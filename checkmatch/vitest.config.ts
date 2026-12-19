import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside the real Workers runtime with a real local D1 database. Gemini is always faked.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { TEST_MIGRATIONS: await readD1Migrations("migrations"), GEMINI_API_KEY: "test-key" },
      },
    })),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});

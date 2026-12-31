import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // macOS can take a second to start a new script while Rust is compiling.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});

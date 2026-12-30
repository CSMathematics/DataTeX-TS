/// <reference types="vite/client" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/features/stoicheia/setupTests.ts"],
    // Unit tests colocated with the component/service they cover.
    include: [
      "src/features/creator/**/*.test.{ts,tsx}",
      "src/stores/**/*.test.{ts,tsx}",
      "src/features/stoicheia/**/*.test.{ts,tsx}",
      "src/components/history/**/*.test.{ts,tsx}",
      "src/components/git/**/*.test.{ts,tsx}",
      "src/components/ui/**/*.test.{ts,tsx}",
      "src/hooks/**/*.test.{ts,tsx}",
      "src/components/database/**/*.test.{ts,tsx}",
      "src/components/layout/**/*.test.{ts,tsx}",
      "src/components/workspace/**/*.test.{ts,tsx}",
      "src/components/settings/**/*.test.{ts,tsx}",
      "src/components/packages/**/*.test.{ts,tsx}",
      "src/components/preambles/**/*.test.{ts,tsx}",
      "src/components/tags/**/*.test.{ts,tsx}",
      "src/components/templates/**/*.test.{ts,tsx}",
      "src/components/metadata/**/*.test.{ts,tsx}",
      "src/services/**/*.test.{ts,tsx}",
      "src/data/**/*.test.{ts,tsx}",
      "src/components/ai/**/*.test.{ts,tsx}",
    ],
  },
});

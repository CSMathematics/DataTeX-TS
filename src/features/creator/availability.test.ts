import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("keeps reading independent of the Creator and AI entry points", async () => {
  vi.stubEnv("VITE_CREATOR_READER", "1");
  vi.stubEnv("VITE_DOCUMENT_CREATOR", "0");
  vi.stubEnv("VITE_CREATOR_AI", "0");
  const flags = await import("./availability");
  expect(flags.readerEnabled).toBe(true);
  expect(flags.profileEnabled).toBe(true);
  expect(flags.creatorEnabled).toBe(false);
  expect(flags.creatorAiEnabled).toBe(false);
});

it("can hide the optional source profile when both entry points are off", async () => {
  vi.stubEnv("VITE_CREATOR_READER", "0");
  vi.stubEnv("VITE_DOCUMENT_CREATOR", "0");
  expect((await import("./availability")).profileEnabled).toBe(false);
});

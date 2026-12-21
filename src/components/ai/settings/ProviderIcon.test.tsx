import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ProviderIcon } from "./ProviderIcon";
import { PROVIDER_DEFINITIONS } from "../../../services/aiProviders";

describe("ProviderIcon", () => {
  it("renders an SVG logo for every provider", () => {
    for (const definition of PROVIDER_DEFINITIONS) {
      const { container, unmount } = render(
        <ProviderIcon providerId={definition.id} size={16} />,
      );
      const svg = container.querySelector("svg");
      expect(svg, definition.id).not.toBeNull();
      expect(svg?.getAttribute("width")).toBe("16");
      unmount();
    }
  });

  it("renders monochrome logos that inherit the theme color", () => {
    const brandIds = [
      "openai",
      "gemini",
      "anthropic",
      "openrouter",
      "groq",
      "mistral",
      "deepseek",
      "xai",
      "ollama",
      "cerebras",
      "together",
      "fireworks",
      "tokenrouter",
      "perplexity",
      "moonshot",
      "zai",
      "lmstudio",
      "vllm",
    ];
    for (const providerId of brandIds) {
      const { container, unmount } = render(
        <ProviderIcon providerId={providerId} size={16} />,
      );
      const paths = Array.from(container.querySelectorAll("path"));
      expect(paths.length, providerId).toBeGreaterThan(0);
      for (const path of paths) {
        expect(path.getAttribute("fill"), providerId).toBe("currentColor");
      }
      expect(container.querySelector("linearGradient")).toBeNull();
      unmount();
    }
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../../i18n";
import { ProviderBrowser } from "./ProviderBrowser";
import { createDefaultProviderConfigs, useAIStore } from "../../../stores/aiStore";

function renderBrowser(onSelect = vi.fn()) {
  render(
    <MantineProvider env="test">
      <ProviderBrowser onSelectProvider={onSelect} />
    </MantineProvider>,
  );
  return onSelect;
}

afterEach(() => {
  cleanup();
  useAIStore.setState({
    provider: "mock",
    providerConfigs: createDefaultProviderConfigs(),
    keyStatus: {},
    legacySecrets: null,
  });
});

describe("ProviderBrowser", () => {
  it("renders the gateway group providers and opens them", async () => {
    await i18n.changeLanguage("en");
    const onSelect = renderBrowser();
    expect(screen.getByText("Gateways & cloud")).toBeInTheDocument();
    for (const name of ["Cerebras", "Together AI", "Fireworks AI", "TokenRouter"]) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    const cerebrasRow = screen.getByRole("button", {
      name: /cerebras: fast inference/i,
    });
    fireEvent.click(cerebrasRow);
    expect(onSelect).toHaveBeenCalledWith("cerebras");
  });

  it("marks configured local providers without API keys as configured", async () => {
    await i18n.changeLanguage("en");
    useAIStore.setState({
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        lmstudio: { model: "local-model", baseUrl: "http://localhost:1234/v1" },
      },
    });
    renderBrowser();
    const lmstudioRow = screen.getByRole("button", {
      name: /lm studio:/i,
    });
    expect(lmstudioRow.textContent).toContain("Configured");
  });
});

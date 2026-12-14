import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { embeddedAiModelCatalog } from "@careerden/contracts";
import { AiProviderSettings } from "./AiProviderSettings";

const embeddedChoices = Object.fromEntries(
  Object.entries(embeddedAiModelCatalog.providers).map(([provider, models]) => [
    provider,
    { recommended: models.recommended, choices: models.choices },
  ]),
) as AiModelChoices;

function status(overrides: Partial<AiCredentialsStatus> = {}): AiCredentialsStatus {
  return { encryptionAvailable: true, activeProvider: null, providers: [], ...overrides };
}

function installBridge(initial: AiCredentialsStatus) {
  const bridge = {
    getStatus: vi.fn(async () => initial),
    save: vi.fn(async (input: AiCredentialsInput): Promise<AiCredentialsSaveResult> =>
      status({
        activeProvider: input.provider,
        providers: [{ provider: input.provider, keyHint: (input.apiKey ?? "0000").slice(-4) }],
      }),
    ),
    remove: vi.fn(async () => status()),
    setActive: vi.fn(async (provider: AiProviderName) =>
      status({ ...initial, activeProvider: provider }),
    ),
    test: vi.fn(async (): Promise<AiCredentialsTestResult> => ({ ok: true })),
    getModels: vi.fn(async (): Promise<AiModelChoices> => embeddedChoices),
  };
  window.electronAPI = { notifyJobApplicationQueued: vi.fn(), aiCredentials: bridge };
  return bridge;
}

describe("AiProviderSettings", () => {
  afterEach(() => {
    cleanup();
    delete window.electronAPI;
  });

  it("explains where keys live when the desktop bridge is unavailable", () => {
    render(<AiProviderSettings />);

    expect(
      screen.getByText("AI provider keys are managed in the Careerden Unplugged desktop app."),
    ).toBeInTheDocument();
  });

  it("selects the active provider and shows only the saved key hint", async () => {
    installBridge(
      status({
        activeProvider: "anthropic",
        providers: [{ provider: "anthropic", model: "claude-sonnet-5-5", keyHint: "9876" }],
      }),
    );

    render(<AiProviderSettings />);

    expect(await screen.findByPlaceholderText("Saved key ending in 9876")).toHaveValue("");
    expect(screen.getByRole("radio", { name: /anthropic/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByLabelText("Model")).toHaveValue("claude-sonnet-5-5");
    expect(screen.getByLabelText("Anthropic API key")).toHaveAttribute("type", "password");
  });

  it("saves a new key, clears the field, and reports the active provider", async () => {
    const bridge = installBridge(status());
    render(<AiProviderSettings />);
    await waitFor(() => expect(bridge.getStatus).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("radio", { name: /google gemini/i }));
    fireEvent.change(screen.getByLabelText("Google Gemini API key"), {
      target: { value: " gemini-key-4321 " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save and use" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Google Gemini is now your AI provider.",
    );
    expect(bridge.save).toHaveBeenCalledWith({ provider: "gemini", apiKey: "gemini-key-4321" });
    expect(screen.getByLabelText("Google Gemini API key")).toHaveValue("");
    expect(screen.getByPlaceholderText("Saved key ending in 4321")).toBeInTheDocument();
  });

  it("shows a failed connection test as an alert", async () => {
    const bridge = installBridge(status());
    bridge.test.mockResolvedValue({ ok: false, message: "Incorrect API key provided." });
    render(<AiProviderSettings />);
    await waitFor(() => expect(bridge.getStatus).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("OpenAI API key"), { target: { value: "sk-bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect API key provided.");
    expect(bridge.test).toHaveBeenCalledWith({ provider: "openai", apiKey: "sk-bad" });
  });

  it("switches to and removes saved keys", async () => {
    const bridge = installBridge(
      status({
        activeProvider: "openai",
        providers: [
          { provider: "openai", keyHint: "1111" },
          { provider: "deepseek", keyHint: "2222" },
        ],
      }),
    );
    render(<AiProviderSettings />);
    await screen.findByPlaceholderText("Saved key ending in 1111");

    fireEvent.click(screen.getByRole("radio", { name: /deepseek/i }));
    fireEvent.click(screen.getByRole("button", { name: "Use saved key" }));
    await waitFor(() => expect(bridge.setActive).toHaveBeenCalledWith("deepseek"));
    fireEvent.click(await screen.findByRole("button", { name: "Remove key" }));

    await waitFor(() => expect(bridge.remove).toHaveBeenCalledWith("deepseek"));
    expect(await screen.findByRole("status")).toHaveTextContent("Removed the DeepSeek key.");
  });

  it("disables saving when secure storage is unavailable", async () => {
    installBridge(status({ encryptionAvailable: false }));
    render(<AiProviderSettings />);

    expect(
      await screen.findByText(
        "Secure storage is unavailable on this system, so API keys cannot be saved.",
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("OpenAI API key"), { target: { value: "sk-key" } });
    expect(screen.getByRole("button", { name: "Save and use" })).toBeDisabled();
  });

  it("shows the bridge's error message without Electron's IPC prefix", async () => {
    const bridge = installBridge(status());
    bridge.save.mockRejectedValue(
      new Error("Error invoking remote method 'ai-credentials-save': Error: Add a key first"),
    );
    render(<AiProviderSettings />);
    await waitFor(() => expect(bridge.getStatus).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("OpenAI API key"), { target: { value: "sk-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and use" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/^Add a key first$/);
  });

  it("reports a key the provider rejects when saving it", async () => {
    const bridge = installBridge(status());
    bridge.save.mockRejectedValue(
      new Error(
        "Error invoking remote method 'ai-credentials-save': Error: Your API key is invalid or revoked. Check it and enter it again.",
      ),
    );
    render(<AiProviderSettings />);
    await waitFor(() => expect(bridge.getStatus).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("OpenAI API key"), { target: { value: "sk-bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and use" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /^Your API key is invalid or revoked\. Check it and enter it again\.$/,
    );
    expect(screen.getByLabelText("OpenAI API key")).toHaveValue("sk-bad");
  });

  it("saves a key the provider could not confirm and says why", async () => {
    const bridge = installBridge(status());
    bridge.save.mockResolvedValue({
      ...status({ activeProvider: "openai", providers: [{ provider: "openai", keyHint: "1234" }] }),
      warning:
        "Saved, but the provider check failed: The provider is temporarily limiting requests. Try again in a few minutes.",
    });
    render(<AiProviderSettings />);
    await waitFor(() => expect(bridge.getStatus).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("OpenAI API key"), { target: { value: "sk-1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and use" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /^Saved, but the provider check failed: The provider is temporarily limiting requests/,
    );
  });

  it("offers the provider's models in a list and saves the chosen one", async () => {
    const bridge = installBridge(status());
    render(<AiProviderSettings />);
    await waitFor(() => expect(bridge.getModels).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("radio", { name: /openrouter/i }));
    const select = screen.getByLabelText("Model");
    expect(select.tagName).toBe("SELECT");
    expect(select).toHaveValue("");
    const options = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual([
      "Recommended (Auto (OpenRouter picks the model))",
      ...embeddedAiModelCatalog.providers.openrouter.choices.map((choice) => choice.label),
    ]);

    fireEvent.change(screen.getByLabelText("OpenRouter API key"), {
      target: { value: "sk-or-key" },
    });
    fireEvent.change(select, { target: { value: "google/gemini-2.5-flash" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and use" }));

    await waitFor(() =>
      expect(bridge.save).toHaveBeenCalledWith({
        provider: "openrouter",
        apiKey: "sk-or-key",
        model: "google/gemini-2.5-flash",
      }),
    );
  });

  it("uses the model list the desktop app fetched", async () => {
    const bridge = installBridge(status());
    bridge.getModels.mockResolvedValue({
      ...embeddedChoices,
      openai: { recommended: "gpt-6", choices: [{ id: "gpt-6", label: "GPT-6" }] },
    });
    render(<AiProviderSettings />);

    const select = screen.getByLabelText("Model");
    await waitFor(() =>
      expect(
        within(select)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Recommended (GPT-6)", "GPT-6"]),
    );
  });

  it("keeps a saved model that is no longer offered selectable", async () => {
    installBridge(
      status({
        activeProvider: "openrouter",
        providers: [{ provider: "openrouter", model: "vendor/old-model:free", keyHint: "5555" }],
      }),
    );
    render(<AiProviderSettings />);

    const select = screen.getByLabelText("Model");
    await waitFor(() => expect(select).toHaveValue("vendor/old-model:free"));
    expect(
      within(select).getByRole("option", { name: "vendor/old-model:free (no longer offered)" }),
    ).toBeInTheDocument();
  });
});

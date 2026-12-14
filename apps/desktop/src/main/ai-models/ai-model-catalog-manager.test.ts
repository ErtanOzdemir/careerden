import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import {
  embeddedAiModelCatalog,
  parseAiModelCatalog,
  toAiModelCatalogV1,
} from "@careerden/contracts";
import { AiModelCatalogManager } from "./ai-model-catalog-manager.js";

const remoteOpenAi = {
  recommended: "gpt-5-mini",
  fallbacks: ["gpt-4.1-mini"],
  choices: [
    { id: "gpt-5-mini", label: "GPT-5 mini" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 mini" },
  ],
};
const remoteCatalog = { schemaVersion: 2, providers: { openai: remoteOpenAi } };

function createManager(overrides: Partial<ConstructorParameters<typeof AiModelCatalogManager>[0]>) {
  return new AiModelCatalogManager({
    readCachedCatalog: vi.fn(async () => undefined),
    writeCachedCatalog: vi.fn(async () => undefined),
    setInterval: vi.fn(),
    logger: { warn: vi.fn() },
    ...overrides,
  });
}

describe("AiModelCatalogManager", () => {
  it("runs on the embedded defaults when the remote catalog cannot be fetched", async () => {
    const manager = createManager({
      fetchCatalog: vi.fn(async () => {
        throw new Error("fetch failed");
      }),
    });

    await manager.start();
    await manager.refresh();

    expect(manager.current()).toEqual(embeddedAiModelCatalog);
    expect(manager.withModels({ provider: "anthropic", apiKey: "key" })).toEqual({
      provider: "anthropic",
      apiKey: "key",
      // Only the models the backend tries; the choices stay in the main process.
      models: {
        recommended: embeddedAiModelCatalog.providers.anthropic.recommended,
        fallbacks: embeddedAiModelCatalog.providers.anthropic.fallbacks,
      },
    });
  });

  it("runs on the embedded defaults when no update repository is configured", async () => {
    const setInterval = vi.fn();
    const manager = createManager({ setInterval });

    await manager.start();

    expect(manager.current()).toEqual(embeddedAiModelCatalog);
    expect(setInterval).not.toHaveBeenCalled();
  });

  it("applies and caches a valid remote catalog, keeping defaults for omitted providers", async () => {
    const writeCachedCatalog = vi.fn(async () => undefined);
    const manager = createManager({
      fetchCatalog: vi.fn(async () => remoteCatalog),
      writeCachedCatalog,
    });

    await manager.refresh();

    expect(manager.current().providers.openai).toEqual(remoteOpenAi);
    expect(manager.current().providers.gemini).toEqual(embeddedAiModelCatalog.providers.gemini);
    expect(writeCachedCatalog).toHaveBeenCalledWith(remoteCatalog);
  });

  it("keeps the cached catalog when the remote one is invalid", async () => {
    const writeCachedCatalog = vi.fn(async () => undefined);
    const manager = createManager({
      readCachedCatalog: vi.fn(async () => remoteCatalog),
      fetchCatalog: vi.fn(async () => ({ schemaVersion: 2, providers: { openai: {} } })),
      writeCachedCatalog,
    });

    await manager.start();
    await manager.refresh();

    expect(manager.current().providers.openai.recommended).toBe("gpt-5-mini");
    expect(writeCachedCatalog).not.toHaveBeenCalled();
  });

  it("reads a version 1 cache written by an older release", async () => {
    const manager = createManager({
      readCachedCatalog: vi.fn(async () => ({
        schemaVersion: 1,
        providers: { openai: { recommended: "gpt-4.1", fallbacks: [] } },
      })),
    });

    await manager.start();

    expect(manager.current().providers.openai).toEqual({
      recommended: "gpt-4.1",
      fallbacks: [],
      choices: embeddedAiModelCatalog.providers.openai.choices,
    });
  });

  it("ignores an invalid cache and refreshes hourly", async () => {
    const setInterval = vi.fn();
    const manager = createManager({
      readCachedCatalog: vi.fn(async () => ({ schemaVersion: 9 })),
      fetchCatalog: vi.fn(async () => {
        throw new Error("offline");
      }),
      setInterval,
    });

    await manager.start();

    expect(manager.current()).toEqual(embeddedAiModelCatalog);
    expect(setInterval).toHaveBeenCalledWith(expect.any(Function), 60 * 60 * 1000);
  });
});

describe("published catalogs", () => {
  async function published(name: string): Promise<unknown> {
    return JSON.parse(await readFile(new URL(`../../../${name}`, import.meta.url), "utf8"));
  }

  it("ai-models-v2.json is a valid catalog that matches the embedded defaults", async () => {
    // Edit both together, so the next release embeds what installed apps already fetch.
    expect(parseAiModelCatalog(await published("ai-models-v2.json"))).toEqual(
      embeddedAiModelCatalog,
    );
  });

  it("ai-models.json gives apps up to v1.2.x the same recommended and fallback models", async () => {
    // Those apps read only version 1 and reject unknown fields, so it never gets the choices.
    expect(await published("ai-models.json")).toEqual(toAiModelCatalogV1(embeddedAiModelCatalog));
  });
});

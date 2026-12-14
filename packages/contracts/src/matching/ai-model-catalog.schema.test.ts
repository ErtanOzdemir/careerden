import { describe, expect, it } from "vitest";
import {
  aiModelCatalogSchema,
  embeddedAiModelCatalog,
  isOfferedAiModel,
  parseAiModelCatalog,
  resolveAiModelCatalog,
  toAiModelCatalogV1,
} from "./ai-model-catalog.schema.js";

const gpt5 = { recommended: "gpt-5", choices: [{ id: "gpt-5", label: "GPT-5" }] };

describe("aiModelCatalogSchema", () => {
  it("accepts the embedded catalog", () => {
    expect(aiModelCatalogSchema.parse(embeddedAiModelCatalog)).toEqual(embeddedAiModelCatalog);
  });

  it("accepts a version 1 catalog, as cached by an older release", () => {
    expect(
      parseAiModelCatalog({ schemaVersion: 1, providers: { openai: { recommended: "gpt-5" } } }),
    ).toEqual({ schemaVersion: 1, providers: { openai: { recommended: "gpt-5", fallbacks: [] } } });
  });

  it("defaults a missing fallback list to empty", () => {
    expect(parseAiModelCatalog({ schemaVersion: 2, providers: { openai: gpt5 } })).toEqual({
      schemaVersion: 2,
      providers: { openai: { ...gpt5, fallbacks: [] } },
    });
  });

  it.each([
    ["an unknown schema version", { schemaVersion: 3, providers: {} }],
    ["an unknown provider", { schemaVersion: 2, providers: { mistral: gpt5 } }],
    [
      "an empty model id",
      { schemaVersion: 2, providers: { openai: { ...gpt5, recommended: " " } } },
    ],
    [
      "a model id with spaces or markup",
      {
        schemaVersion: 2,
        providers: {
          openai: { recommended: "gpt <script>", choices: [{ id: "gpt <script>", label: "x" }] },
        },
      },
    ],
    ["an unknown provider field", { schemaVersion: 2, providers: { openai: { ...gpt5, x: 1 } } }],
    [
      "a provider without choices",
      { schemaVersion: 2, providers: { openai: { recommended: "a" } } },
    ],
    [
      "a recommended model that is not a choice",
      { schemaVersion: 2, providers: { openai: { ...gpt5, recommended: "gpt-4.1" } } },
    ],
    [
      "a model offered twice",
      {
        schemaVersion: 2,
        providers: { openai: { ...gpt5, choices: [...gpt5.choices, ...gpt5.choices] } },
      },
    ],
    ["choices in a version 1 catalog", { schemaVersion: 1, providers: { openai: gpt5 } }],
  ])("rejects %s", (_label, value) => {
    expect(() => parseAiModelCatalog(value)).toThrow();
  });
});

describe("resolveAiModelCatalog", () => {
  it("uses the embedded defaults without a catalog", () => {
    expect(resolveAiModelCatalog()).toBe(embeddedAiModelCatalog);
  });

  it("overrides only the providers the catalog lists", () => {
    const gemini = {
      recommended: "gemini-3-flash",
      fallbacks: ["gemini-2.5-flash"],
      choices: [{ id: "gemini-3-flash", label: "Gemini 3 Flash" }],
    };
    const resolved = resolveAiModelCatalog(
      parseAiModelCatalog({ schemaVersion: 2, providers: { gemini } }),
    );

    expect(resolved.providers.gemini).toEqual(gemini);
    expect(resolved.providers.openai).toEqual(embeddedAiModelCatalog.providers.openai);
  });

  it("offers the embedded choices for a version 1 provider, plus its recommended model", () => {
    const resolved = resolveAiModelCatalog(
      parseAiModelCatalog({
        schemaVersion: 1,
        providers: {
          openai: { recommended: "gpt-4.1" },
          gemini: { recommended: "gemini-3-flash", fallbacks: ["gemini-2.5-flash"] },
        },
      }),
    );

    expect(resolved.providers.openai).toEqual({
      recommended: "gpt-4.1",
      fallbacks: [],
      choices: embeddedAiModelCatalog.providers.openai.choices,
    });
    expect(resolved.providers.gemini.choices).toEqual([
      { id: "gemini-3-flash", label: "gemini-3-flash" },
      ...embeddedAiModelCatalog.providers.gemini.choices,
    ]);
  });
});

describe("toAiModelCatalogV1", () => {
  it("keeps the recommended and fallback models a version 1 reader accepts", () => {
    const v1 = toAiModelCatalogV1(embeddedAiModelCatalog);

    expect(parseAiModelCatalog(v1)).toEqual(v1);
    expect(v1.providers.openai).toEqual({
      recommended: embeddedAiModelCatalog.providers.openai.recommended,
      fallbacks: embeddedAiModelCatalog.providers.openai.fallbacks,
    });
  });
});

describe("isOfferedAiModel", () => {
  it("accepts only the provider's own choices", () => {
    expect(isOfferedAiModel(embeddedAiModelCatalog, "openai", "gpt-4.1")).toBe(true);
    expect(isOfferedAiModel(embeddedAiModelCatalog, "openai", "gpt-4.1-mni")).toBe(false);
    expect(isOfferedAiModel(embeddedAiModelCatalog, "openai", "claude-haiku-5-5")).toBe(false);
  });
});

import { z } from "zod";

export const aiProviderNameSchema = z.enum([
  "openai",
  "gemini",
  "deepseek",
  "anthropic",
  "openrouter",
]);

export type AiProviderName = z.infer<typeof aiProviderNameSchema>;

// Provider model ids are short tokens such as "gpt-4.1-mini" or "vendor/model:free".
export const aiModelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/, "Must be a provider model id");

export const aiProviderModelsSchema = z
  .object({
    /** The model new analyses use unless the user picked one. */
    recommended: aiModelIdSchema,
    /** Tried in order when a model is reported as not found or retired. */
    fallbacks: z.array(aiModelIdSchema).max(10).default([]),
  })
  .strict();

export type AiProviderModels = z.infer<typeof aiProviderModelsSchema>;

/** A model the user can pick on the AI provider page. */
export const aiModelChoiceSchema = z
  .object({
    id: aiModelIdSchema,
    label: z.string().trim().min(1).max(80),
  })
  .strict();

export type AiModelChoice = z.infer<typeof aiModelChoiceSchema>;

export const aiProviderModelOptionsSchema = aiProviderModelsSchema
  .extend({
    /** Every model offered for the provider, in display order. Includes the recommended one. */
    choices: z.array(aiModelChoiceSchema).min(1).max(30),
  })
  .strict()
  .superRefine((models, context) => {
    const ids = models.choices.map((choice) => choice.id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: "custom", path: ["choices"], message: "Model ids must be unique" });
    }
    if (!ids.includes(models.recommended)) {
      context.addIssue({
        code: "custom",
        path: ["recommended"],
        message: "The recommended model must be one of the choices",
      });
    }
  });

export type AiProviderModelOptions = z.infer<typeof aiProviderModelOptionsSchema>;

/**
 * The first remotely updatable catalog, `ai-models.json`, still read by apps up to v1.2.x. Its
 * schema is strict, so those apps reject any field added to it; newer fields go in version 2.
 */
export const aiModelCatalogV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    providers: z
      .object({
        openai: aiProviderModelsSchema.optional(),
        gemini: aiProviderModelsSchema.optional(),
        deepseek: aiProviderModelsSchema.optional(),
        anthropic: aiProviderModelsSchema.optional(),
        openrouter: aiProviderModelsSchema.optional(),
      })
      .strict(),
  })
  .strict();

/**
 * The remotely updatable `ai-models-v2.json`: per provider, the models the user can pick plus the
 * recommended and fallback models. Providers that are missing from a remote file keep their
 * embedded defaults, so the file can be trimmed to the providers that changed.
 */
export const aiModelCatalogV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    providers: z
      .object({
        openai: aiProviderModelOptionsSchema.optional(),
        gemini: aiProviderModelOptionsSchema.optional(),
        deepseek: aiProviderModelOptionsSchema.optional(),
        anthropic: aiProviderModelOptionsSchema.optional(),
        openrouter: aiProviderModelOptionsSchema.optional(),
      })
      .strict(),
  })
  .strict();

/** Either catalog version: a cache written by an older release may still hold version 1. */
export const aiModelCatalogSchema = z.discriminatedUnion("schemaVersion", [
  aiModelCatalogV1Schema,
  aiModelCatalogV2Schema,
]);

export type AiModelCatalogV1 = z.infer<typeof aiModelCatalogV1Schema>;
export type AiModelCatalogV2 = z.infer<typeof aiModelCatalogV2Schema>;
export type AiModelCatalog = z.infer<typeof aiModelCatalogSchema>;

export interface ResolvedAiModelCatalog {
  schemaVersion: 2;
  providers: Record<AiProviderName, AiProviderModelOptions>;
}

/**
 * The defaults compiled into each release. They apply when the remote catalog has never been
 * fetched, and to providers it leaves out. Keep them equal to `apps/desktop/ai-models-v2.json`.
 */
export const embeddedAiModelCatalog: ResolvedAiModelCatalog = {
  schemaVersion: 2,
  providers: {
    openai: {
      recommended: "gpt-4.1-mini",
      fallbacks: ["gpt-4o-mini"],
      choices: [
        { id: "gpt-4.1-mini", label: "GPT-4.1 mini" },
        { id: "gpt-4.1", label: "GPT-4.1" },
        { id: "gpt-4o-mini", label: "GPT-4o mini" },
        { id: "gpt-5-mini", label: "GPT-5 mini" },
        { id: "gpt-5", label: "GPT-5" },
      ],
    },
    gemini: {
      recommended: "gemini-2.5-flash",
      fallbacks: ["gemini-flash-latest"],
      choices: [
        { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
        { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite" },
        { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
        { id: "gemini-flash-latest", label: "Gemini Flash (latest)" },
      ],
    },
    deepseek: {
      recommended: "deepseek-chat",
      fallbacks: ["deepseek-flash"],
      choices: [{ id: "deepseek-chat", label: "DeepSeek Chat" }],
    },
    anthropic: {
      recommended: "claude-haiku-5-5",
      fallbacks: ["claude-haiku-4-5"],
      choices: [
        { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
        { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
        { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
        { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
      ],
    },
    openrouter: {
      recommended: "openrouter/auto",
      fallbacks: [],
      choices: [
        { id: "openrouter/auto", label: "Auto (OpenRouter picks the model)" },
        { id: "openai/gpt-4.1-mini", label: "OpenAI GPT-4.1 mini" },
        { id: "anthropic/claude-haiku-4.5", label: "Anthropic Claude Haiku 4.5" },
        { id: "google/gemini-2.5-flash", label: "Google Gemini 2.5 Flash" },
        { id: "deepseek/deepseek-chat", label: "DeepSeek Chat" },
      ],
    },
  },
};

export function parseAiModelCatalog(value: unknown): AiModelCatalog {
  return aiModelCatalogSchema.parse(value);
}

/**
 * Fills providers the catalog leaves out with the embedded defaults. A version 1 provider has no
 * choices of its own, so it keeps the embedded ones, with its recommended model added when they
 * do not list it.
 */
export function resolveAiModelCatalog(catalog?: AiModelCatalog): ResolvedAiModelCatalog {
  if (!catalog) return embeddedAiModelCatalog;

  const providers = { ...embeddedAiModelCatalog.providers };
  for (const name of aiProviderNameSchema.options) {
    const models = catalog.providers[name];
    if (!models) continue;
    if ("choices" in models) {
      providers[name] = models;
      continue;
    }
    const choices = embeddedAiModelCatalog.providers[name].choices;
    providers[name] = {
      ...models,
      choices: choices.some((choice) => choice.id === models.recommended)
        ? choices
        : [{ id: models.recommended, label: models.recommended }, ...choices],
    };
  }
  return { schemaVersion: 2, providers };
}

/** The version 1 catalog that apps up to v1.2.x read: the same models without the choices. */
export function toAiModelCatalogV1(catalog: ResolvedAiModelCatalog): AiModelCatalogV1 {
  const providers: AiModelCatalogV1["providers"] = {};
  for (const name of aiProviderNameSchema.options) {
    const { recommended, fallbacks } = catalog.providers[name];
    providers[name] = { recommended, fallbacks };
  }
  return { schemaVersion: 1, providers };
}

/** Whether the user may pick this model for the provider. */
export function isOfferedAiModel(
  catalog: ResolvedAiModelCatalog,
  provider: AiProviderName,
  model: string,
): boolean {
  return catalog.providers[provider].choices.some((choice) => choice.id === model);
}

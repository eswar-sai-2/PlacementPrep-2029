import { z } from "zod";
import { extractGeminiText, GeneratedQuestionValidationError } from "./schema";

export type AIProviderId = "gemini" | "groq";

export interface ProviderEnvConfig {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
}

export interface ProviderAttemptTarget {
  provider: AIProviderId;
  providerLabel: string;
  model: string;
  apiKey: string;
  isFallbackModel?: boolean;
}

export interface ProviderFailureSummary {
  provider: AIProviderId;
  providerLabel: string;
  model: string;
  status: number | null;
  code: string;
  category:
    | "missing_api_key"
    | "invalid_api_key"
    | "access_denied"
    | "model_unavailable"
    | "rate_limited"
    | "quota_exhausted"
    | "temporarily_unavailable"
    | "bad_request"
    | "timeout"
    | "network_error"
    | "invalid_response";
  message: string;
}

export type ProviderGenerationResult =
  | {
      ok: true;
      provider: AIProviderId;
      providerLabel: string;
      model: string;
      text: string;
      httpStatus: number;
      failuresBeforeSuccess: ProviderFailureSummary[];
    }
  | {
      ok: false;
      httpStatus: number;
      error: string;
      failures: ProviderFailureSummary[];
      noProvidersConfigured?: boolean;
    };

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

const MODEL_NAME_REGEX = /^[a-zA-Z0-9._/:+-]{1,120}$/;
const GEMINI_MODEL_REGEX = /^[a-zA-Z0-9._-]{1,100}$/;

const MAX_GEMINI_PRIMARY_503_RETRIES = 1;
const RETRY_BASE_DELAY_MS = 400;
const DEFAULT_BUDGET_MS = 45_000;
const DEFAULT_ATTEMPT_TIMEOUT_MS = 16_000;
const RETRY_TIMEOUT_MS = 8_000;

export function sanitizeSecretMessage(message: string, secrets: string[]): string {
  let result = message;
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      result = result.replaceAll(secret, "[REDACTED]");
    }
  }
  return result
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
    .replace(/gsk_[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [REDACTED]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 600);
}

function classifyHttpError(
  status: number,
  code: string,
  message: string
): ProviderFailureSummary["category"] {
  const normalized = `${code} ${message}`.toLocaleUpperCase();
  if (status === 429) {
    if (normalized.includes("QUOTA") || normalized.includes("RESOURCE_EXHAUSTED")) {
      return "quota_exhausted";
    }
    return "rate_limited";
  }
  if (status === 401 || normalized.includes("API_KEY_INVALID") || normalized.includes("INVALID API KEY")) {
    return "invalid_api_key";
  }
  if (status === 403 || normalized.includes("PERMISSION_DENIED") || normalized.includes("SERVICE_DISABLED")) {
    return "access_denied";
  }
  if (status === 404 || normalized.includes("NOT_FOUND") || normalized.includes("MODEL_NOT_FOUND")) {
    return "model_unavailable";
  }
  if (status === 503 || status === 502 || status === 504) {
    return "temporarily_unavailable";
  }
  if (status === 400 || normalized.includes("INVALID_ARGUMENT")) {
    return "bad_request";
  }
  return "temporarily_unavailable";
}

function parseProviderErrorBody(
  body: unknown,
  status: number,
  providerLabel: string,
  secrets: string[]
): { code: string; message: string } {
  const parsed = z.object({
    error: z.object({
      code: z.union([z.number(), z.string()]).optional(),
      status: z.string().optional(),
      message: z.string().optional(),
    }).passthrough(),
  }).safeParse(body);

  if (!parsed.success) {
    return {
      code: `HTTP_${status}`,
      message: `${providerLabel} returned an unreadable error response (HTTP ${status}).`,
    };
  }

  return {
    code: parsed.data.error.status ?? parsed.data.error.code?.toString() ?? `HTTP_${status}`,
    message: sanitizeSecretMessage(
      parsed.data.error.message ?? `No error message supplied by ${providerLabel}.`,
      secrets
    ),
  };
}

export function extractOpenAICompatibleText(payload: unknown, providerLabel: string): string {
  const schema = z.object({
    choices: z.array(z.object({
      message: z.object({
        content: z.union([
          z.string(),
          z.array(z.object({ text: z.string().optional() }).passthrough()),
        ]).nullable().optional(),
      }).passthrough(),
    }).passthrough()).min(1),
  }).passthrough();

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new GeneratedQuestionValidationError([{
      questionIndex: null,
      field: "response.choices",
      code: "invalid_provider_response",
      message: `${providerLabel} response is missing the expected message content structure.`,
    }]);
  }

  const rawContent = parsed.data.choices[0].message.content;
  const text = typeof rawContent === "string"
    ? rawContent.trim()
    : Array.isArray(rawContent)
      ? rawContent.map((part) => part.text ?? "").join("").trim()
      : "";

  if (!text) {
    throw new GeneratedQuestionValidationError([{
      questionIndex: null,
      field: "response.choices[0].message.content",
      code: "missing_response_text",
      message: `${providerLabel} returned an empty response.`,
    }]);
  }

  return text;
}

export function buildProviderPlan(env: ProviderEnvConfig): {
  targets: ProviderAttemptTarget[];
  configWarnings: ProviderFailureSummary[];
} {
  const targets: ProviderAttemptTarget[] = [];
  const configWarnings: ProviderFailureSummary[] = [];

  const geminiKey = env.GEMINI_API_KEY?.trim() ?? "";
  if (geminiKey) {
    const primary = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
    const fallback = env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;
    if (GEMINI_MODEL_REGEX.test(primary)) {
      targets.push({
        provider: "gemini",
        providerLabel: "Gemini",
        model: primary,
        apiKey: geminiKey,
        isFallbackModel: false,
      });
    } else {
      configWarnings.push({
        provider: "gemini",
        providerLabel: "Gemini",
        model: "[invalid]",
        status: null,
        code: "INVALID_MODEL_CONFIGURATION",
        category: "model_unavailable",
        message: "GEMINI_MODEL contains unsupported characters.",
      });
    }

    if (fallback && fallback !== primary) {
      if (GEMINI_MODEL_REGEX.test(fallback)) {
        targets.push({
          provider: "gemini",
          providerLabel: "Gemini",
          model: fallback,
          apiKey: geminiKey,
          isFallbackModel: true,
        });
      } else {
        configWarnings.push({
          provider: "gemini",
          providerLabel: "Gemini",
          model: "[invalid]",
          status: null,
          code: "INVALID_FALLBACK_MODEL_CONFIGURATION",
          category: "model_unavailable",
          message: "GEMINI_FALLBACK_MODEL contains unsupported characters.",
        });
      }
    }
  }

  const groqKey = env.GROQ_API_KEY?.trim() ?? "";
  if (groqKey) {
    const groqModel = env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
    if (MODEL_NAME_REGEX.test(groqModel)) {
      targets.push({
        provider: "groq",
        providerLabel: "Groq",
        model: groqModel,
        apiKey: groqKey,
      });
    } else {
      configWarnings.push({
        provider: "groq",
        providerLabel: "Groq",
        model: "[invalid]",
        status: null,
        code: "INVALID_MODEL_CONFIGURATION",
        category: "model_unavailable",
        message: "GROQ_MODEL contains unsupported characters.",
      });
    }
  }

  return { targets, configWarnings };
}

function summarizeFailureMessage(failures: ProviderFailureSummary[]): {
  httpStatus: number;
  error: string;
} {
  if (failures.length === 0) {
    return {
      httpStatus: 503,
      error: "AI question generation is not configured. Add GEMINI_API_KEY (and optional GROQ_API_KEY fallback) to your server environment and restart the app.",
    };
  }

  const uniqueProviders = [...new Set(failures.map((f) => f.providerLabel))];
  const allQuotaOrRate = failures.every((f) => f.category === "quota_exhausted" || f.category === "rate_limited");
  const allInvalidKey = failures.every((f) => f.category === "invalid_api_key");
  const allUnavailableOrTimeout = failures.every(
    (f) => f.category === "temporarily_unavailable" || f.category === "timeout"
  );

  if (failures.length === 1) {
    const f = failures[0];
    switch (f.category) {
      case "invalid_api_key":
        return { httpStatus: 502, error: `${f.providerLabel} rejected the API key (${f.code}). Check the configured server key and try again.` };
      case "access_denied":
        return { httpStatus: 502, error: `${f.providerLabel} denied access (${f.code}). Check that the API key has access to ${f.model}.` };
      case "quota_exhausted":
        return { httpStatus: 429, error: `${f.providerLabel} free quota is exhausted (${f.code}). Wait for quota reset or configure Groq fallback.` };
      case "rate_limited":
        return { httpStatus: 429, error: `${f.providerLabel} rate limit exceeded (${f.code}). Please wait a moment and try again.` };
      case "model_unavailable":
        return { httpStatus: 502, error: `${f.providerLabel} model "${f.model}" is unavailable (${f.code}). Update the configured model identifier.` };
      case "timeout":
        return { httpStatus: 504, error: `${f.providerLabel} model "${f.model}" timed out. Please try again.` };
      case "temporarily_unavailable":
        return { httpStatus: 503, error: `${f.providerLabel} is temporarily unavailable (${f.code}). Please wait a moment and try again.` };
      default:
        return { httpStatus: 502, error: `${f.providerLabel} failed (${f.code}): ${f.message}` };
    }
  }

  const detail = failures
    .map((f) => `${f.providerLabel}/${f.model}: ${f.category.replaceAll("_", " ")}${f.code ? ` (${f.code})` : ""}`)
    .join("; ");

  if (allQuotaOrRate) {
    return {
      httpStatus: 429,
      error: `All configured AI providers (${uniqueProviders.join(", ")}) are rate-limited or out of free quota. ${detail}.`,
    };
  }
  if (allInvalidKey) {
    return {
      httpStatus: 502,
      error: `All configured AI providers (${uniqueProviders.join(", ")}) rejected their API keys. ${detail}.`,
    };
  }
  if (allUnavailableOrTimeout) {
    return {
      httpStatus: 503,
      error: `All configured AI providers (${uniqueProviders.join(", ")}) are temporarily unavailable or timed out. Please wait a moment and try again. (${detail})`,
    };
  }
  return {
    httpStatus: 503,
    error: `All configured AI providers (${uniqueProviders.join(", ")}) failed. (${detail})`,
  };
}

export async function generateTextWithProviders(options: {
  prompt: string;
  env: ProviderEnvConfig;
  fetchFn?: typeof fetch;
  budgetMs?: number;
  attemptTimeoutMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  onlyTarget?: { provider: AIProviderId; model: string };
}): Promise<ProviderGenerationResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  const sleepFn = options.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const startedAt = Date.now();

  const allSecrets = [
    options.env.GEMINI_API_KEY?.trim() ?? "",
    options.env.GROQ_API_KEY?.trim() ?? "",
  ].filter(Boolean);

  const { targets: plannedTargets, configWarnings } = buildProviderPlan(options.env);
  const targets = options.onlyTarget
    ? plannedTargets.filter(
        (t) => t.provider === options.onlyTarget!.provider && t.model === options.onlyTarget!.model
      )
    : plannedTargets;

  if (targets.length === 0) {
    if (configWarnings.length > 0 && !options.onlyTarget) {
      const summary = summarizeFailureMessage(configWarnings);
      return {
        ok: false,
        httpStatus: summary.httpStatus,
        error: summary.error,
        failures: configWarnings,
        noProvidersConfigured: false,
      };
    }
    return {
      ok: false,
      httpStatus: 503,
      error: "AI question generation is not configured. Add GEMINI_API_KEY (and optional GROQ_API_KEY fallback) to your server environment and restart the app.",
      failures: configWarnings,
      noProvidersConfigured: true,
    };
  }

  const failures: ProviderFailureSummary[] = [...configWarnings];

  for (const target of targets) {
    const maxRetries =
      target.provider === "gemini" && !target.isFallbackModel && !options.onlyTarget
        ? MAX_GEMINI_PRIMARY_503_RETRIES
        : 0;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const remaining = budgetMs - (Date.now() - startedAt);
      if (remaining <= 0) {
        failures.push({
          provider: target.provider,
          providerLabel: target.providerLabel,
          model: target.model,
          status: null,
          code: "TIMEOUT",
          category: "timeout",
          message: "Generation time budget exhausted before this provider could be attempted.",
        });
        break;
      }

      const timeout = Math.min(attempt === 0 ? attemptTimeoutMs : RETRY_TIMEOUT_MS, remaining);

      try {
        let response: Response;
        if (target.provider === "gemini") {
          response = await fetchFn(
            `https://generativelanguage.googleapis.com/v1beta/models/${target.model}:generateContent`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": target.apiKey,
              },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: options.prompt }] }],
                generationConfig: {
                  responseMimeType: "application/json",
                  temperature: 0.3,
                },
              }),
              signal: AbortSignal.timeout(timeout),
            }
          );
        } else {
          response = await fetchFn("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${target.apiKey}`,
            },
            body: JSON.stringify({
              model: target.model,
              messages: [
                {
                  role: "system",
                  content: "Return only a valid JSON array matching the requested schema. No markdown or prose.",
                },
                { role: "user", content: options.prompt },
              ],
              temperature: 0.3,
            }),
            signal: AbortSignal.timeout(timeout),
          });
        }

        if (response.ok) {
          let payload: unknown;
          try {
            payload = await response.json();
          } catch {
            failures.push({
              provider: target.provider,
              providerLabel: target.providerLabel,
              model: target.model,
              status: response.status,
              code: "INVALID_PROVIDER_JSON",
              category: "invalid_response",
              message: `${target.providerLabel} returned a non-JSON response body.`,
            });
            break;
          }

          try {
            const text = target.provider === "gemini"
              ? extractGeminiText(payload)
              : extractOpenAICompatibleText(payload, target.providerLabel);
            return {
              ok: true,
              provider: target.provider,
              providerLabel: target.providerLabel,
              model: target.model,
              text,
              httpStatus: response.status,
              failuresBeforeSuccess: failures,
            };
          } catch (extractErr) {
            failures.push({
              provider: target.provider,
              providerLabel: target.providerLabel,
              model: target.model,
              status: response.status,
              code: extractErr instanceof GeneratedQuestionValidationError
                ? (extractErr.issues[0]?.code ?? "INVALID_PROVIDER_RESPONSE")
                : "INVALID_PROVIDER_RESPONSE",
              category: "invalid_response",
              message: extractErr instanceof Error
                ? sanitizeSecretMessage(extractErr.message, allSecrets)
                : `${target.providerLabel} returned an unreadable payload.`,
            });
            break;
          }
        }

        let errBody: unknown = null;
        try {
          errBody = await response.json();
        } catch {
          errBody = null;
        }
        const details = parseProviderErrorBody(errBody, response.status, target.providerLabel, allSecrets);
        const category = classifyHttpError(response.status, details.code, details.message);

        if (response.status === 503 && attempt < maxRetries) {
          const delay = RETRY_BASE_DELAY_MS * (2 ** attempt);
          if (Date.now() - startedAt + delay < budgetMs) {
            await sleepFn(delay);
            continue;
          }
        }

        failures.push({
          provider: target.provider,
          providerLabel: target.providerLabel,
          model: target.model,
          status: response.status,
          code: details.code,
          category,
          message: details.message,
        });
        break;
      } catch (err) {
        const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        failures.push({
          provider: target.provider,
          providerLabel: target.providerLabel,
          model: target.model,
          status: null,
          code: isTimeout ? "TimeoutError" : (err instanceof Error ? err.name : "NETWORK_ERROR"),
          category: isTimeout ? "timeout" : "network_error",
          message: sanitizeSecretMessage(
            err instanceof Error ? err.message : "Network error while contacting AI provider.",
            allSecrets
          ),
        });
        break;
      }
    }
  }

  const summary = summarizeFailureMessage(failures);
  return {
    ok: false,
    httpStatus: summary.httpStatus,
    error: summary.error,
    failures,
  };
}

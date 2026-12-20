import { CHAT_MODEL, FALLBACK_MODEL, type ChatMessage, type Env } from "../types";

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  /** JSON Schema for Workers AI JSON Mode. When set, the model is constrained to this shape. */
  jsonSchema?: Record<string, unknown>;
  /** Abort the primary model after this many ms and move to the fallback. */
  timeoutMs?: number;
}

/** Pulls the text out of whatever shape Workers AI returns for a chat model. */
export function readText(out: unknown): string {
  if (typeof out === "string") return out;
  const o = out as any;
  if (typeof o?.response === "string") return o.response;
  // JSON Mode returns the parsed object in `response`.
  if (o?.response && typeof o.response === "object") return JSON.stringify(o.response);
  const choice = o?.choices?.[0]?.message?.content;
  if (typeof choice === "string") return choice;
  return "";
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

async function callModel(
  env: Env,
  model: string,
  messages: ChatMessage[],
  opts: ChatOptions,
  useSchema: boolean,
  timeoutMs: number,
): Promise<string> {
  const params: Record<string, unknown> = {
    messages,
    max_tokens: opts.maxTokens ?? 512,
    temperature: opts.temperature ?? 0.4,
  };
  if (useSchema && opts.jsonSchema) {
    params.response_format = { type: "json_schema", json_schema: opts.jsonSchema };
  }
  const text = readText(
    await withTimeout(env.AI.run(model as any, params as any), timeoutMs, model),
  ).trim();
  if (!text) throw new Error(`${model} returned an empty response`);
  return text;
}

/**
 * Runs the chat model with a fallback chain:
 *   1. 70B (with JSON schema, if given)
 *   2. 70B without schema  (only when a schema was given, e.g. "JSON Mode couldn't be met")
 *   3. 8B fallback model   (with schema if given; plain if that fails too)
 * Throws only if every attempt fails.
 */
export async function runChat(
  env: Env,
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const attempts: Array<[string, boolean]> = opts.jsonSchema
    ? [
        [CHAT_MODEL, true],
        [CHAT_MODEL, false],
        [FALLBACK_MODEL, true],
        [FALLBACK_MODEL, false],
      ]
    : [
        [CHAT_MODEL, false],
        [FALLBACK_MODEL, false],
      ];

  let lastErr: unknown;
  for (const [model, useSchema] of attempts) {
    try {
      return await callModel(env, model, messages, opts, useSchema, timeoutMs);
    } catch (err) {
      lastErr = err;
      console.warn(`LLM attempt failed (${model}, schema=${useSchema}):`, err);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("All LLM attempts failed");
}

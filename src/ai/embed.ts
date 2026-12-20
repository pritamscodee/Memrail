import { EMBED_MODEL, type Env } from "../types";

/** bge-base-en-v1.5 accepts up to 512 tokens; clip well before that. */
const MAX_CHARS = 2000;

function clean(text: string): string {
  const t = (text ?? "").toString().trim().slice(0, MAX_CHARS);
  // The model rejects empty strings, which would fail the whole batch.
  return t || " ";
}

/** Embeds one or more strings with bge-base-en-v1.5 (768 dimensions). */
export async function embedMany(env: Env, texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const out = (await env.AI.run(EMBED_MODEL as any, { text: texts.map(clean) } as any)) as {
    data?: number[][];
  };
  if (!out?.data || out.data.length !== texts.length) {
    throw new Error("Embedding model returned an unexpected result");
  }
  return out.data;
}

export async function embedOne(env: Env, text: string): Promise<number[]> {
  return (await embedMany(env, [text]))[0];
}

/** Cosine similarity, used by the D1-only fallback search. */
export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

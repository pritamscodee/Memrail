import { cosine, embedOne } from "../ai/embed";
import type { Env, Memory, RecalledMemory } from "../types";

/**
 * Storage design
 * - D1 is the source of truth (fact text + metadata + a copy of the embedding as JSON).
 * - Vectorize holds the same vectors for fast semantic search.
 * - Vectorize is eventually consistent (a new vector can take a few seconds to become
 *   searchable), so search also scans D1 rows touched in the last 2 minutes with cosine.
 *   That keeps "tell Agent 1, ask Agent 2 right away" working in a live demo.
 */

type Row = Memory & { embedding: string | null; updated_at: string | null };

const strip = (r: Row): Memory => ({
  id: r.id,
  user_id: r.user_id,
  fact: r.fact,
  category: r.category,
  source_agent: r.source_agent,
  created_at: r.created_at,
});

export async function listMemories(env: Env, userId: string): Promise<Memory[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, user_id, fact, category, source_agent, created_at
       FROM memories WHERE user_id = ? ORDER BY created_at DESC LIMIT 200`,
  )
    .bind(userId)
    .all<Memory>();
  return results ?? [];
}

export async function getMemory(env: Env, id: string): Promise<Memory | null> {
  return (
    (await env.DB.prepare(
      `SELECT id, user_id, fact, category, source_agent, created_at FROM memories WHERE id = ?`,
    )
      .bind(id)
      .first<Memory>()) ?? null
  );
}

async function upsertVector(env: Env, id: string, userId: string, values: number[]) {
  if (!env.VECTORIZE) return;
  try {
    await env.VECTORIZE.upsert([{ id, values, metadata: { user_id: userId } }]);
  } catch (err) {
    // D1 copy of the embedding still makes search work, so don't fail the request.
    console.error("Vectorize upsert failed:", err);
  }
}

export async function addMemory(
  env: Env,
  userId: string,
  fact: string,
  category: string,
  sourceAgent: string,
): Promise<Memory> {
  const id = crypto.randomUUID();
  const vector = await embedOne(env, fact);
  await env.DB.prepare(
    `INSERT INTO memories (id, user_id, fact, category, source_agent, embedding, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
  )
    .bind(id, userId, fact, category, sourceAgent, JSON.stringify(vector))
    .run();
  await upsertVector(env, id, userId, vector);
  return (await getMemory(env, id))!;
}

export async function updateMemory(
  env: Env,
  id: string,
  fact: string,
  category?: string,
): Promise<Memory | null> {
  const existing = await getMemory(env, id);
  if (!existing) return null;
  const vector = await embedOne(env, fact);
  await env.DB.prepare(
    `UPDATE memories
        SET fact = ?, category = ?, embedding = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
  )
    .bind(fact, category ?? existing.category, JSON.stringify(vector), id)
    .run();
  await upsertVector(env, id, existing.user_id, vector);
  return getMemory(env, id);
}

export async function deleteMemory(env: Env, id: string): Promise<boolean> {
  const res = await env.DB.prepare(`DELETE FROM memories WHERE id = ?`).bind(id).run();
  if (env.VECTORIZE) {
    try {
      await env.VECTORIZE.deleteByIds([id]);
    } catch (err) {
      console.error("Vectorize delete failed:", err);
    }
  }
  return (res.meta?.changes ?? 0) > 0;
}

/** Semantic search. Returns best matches above minScore, highest first. */
export async function searchMemories(
  env: Env,
  userId: string,
  query: string,
  topK = 4,
  minScore = 0.45,
): Promise<RecalledMemory[]> {
  const qv = await embedOne(env, query);
  const scores = new Map<string, number>();

  // 1) Vectorize (fast path for large vaults)
  if (env.VECTORIZE) {
    try {
      const res = await env.VECTORIZE.query(qv, { topK: Math.min(topK * 4, 20) });
      for (const m of res.matches ?? []) scores.set(m.id, m.score);
    } catch (err) {
      console.error("Vectorize query failed:", err);
    }
  }

  // 2) D1 cosine over rows not yet indexed (or everything, if Vectorize is unavailable)
  const recentOnly = !!env.VECTORIZE;
  const sql = `SELECT id, embedding FROM memories
                WHERE user_id = ? AND embedding IS NOT NULL
                ${recentOnly ? "AND updated_at >= datetime('now', '-2 minutes')" : ""}
                LIMIT 500`;
  const { results } = await env.DB.prepare(sql).bind(userId).all<{ id: string; embedding: string }>();
  for (const r of results ?? []) {
    try {
      const s = cosine(qv, JSON.parse(r.embedding));
      scores.set(r.id, Math.max(scores.get(r.id) ?? 0, s));
    } catch {
      /* skip corrupt embedding */
    }
  }

  const ranked = [...scores.entries()]
    .filter(([, s]) => s >= minScore)
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK * 2);
  if (ranked.length === 0) return [];

  // Hydrate from D1 and enforce user ownership (Vectorize isn't filtered by user).
  const placeholders = ranked.map(() => "?").join(",");
  const { results: rows } = await env.DB.prepare(
    `SELECT id, user_id, fact, category, source_agent, created_at
       FROM memories WHERE user_id = ? AND id IN (${placeholders})`,
  )
    .bind(userId, ...ranked.map(([id]) => id))
    .all<Memory>();

  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  return ranked
    .map(([id, score]) => (byId.has(id) ? { ...byId.get(id)!, score } : null))
    .filter((m): m is RecalledMemory => m !== null)
    .slice(0, topK);
}

/** Finds the stored memory that an "update" fact is replacing. */
export async function findReplacementTarget(
  env: Env,
  userId: string,
  replaces: string | undefined,
  newFact: string,
): Promise<Memory | null> {
  const all = await listMemories(env, userId);
  if (replaces) {
    const exact = all.find((m) => m.fact.trim().toLowerCase() === replaces.trim().toLowerCase());
    if (exact) return exact;
  }
  const near = await searchMemories(env, userId, replaces || newFact, 1, 0.7);
  return near[0] ?? null;
}

/** True if a near-identical fact is already stored. */
export async function isDuplicate(env: Env, userId: string, fact: string): Promise<boolean> {
  const near = await searchMemories(env, userId, fact, 1, 0.93);
  return near.length > 0;
}


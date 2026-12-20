import { extractFacts } from "./ai/extract";
import { respondWithMemory } from "./ai/respond";
import { runCouncil } from "./ai/council";
import {
  addMemory,
  deleteMemory,
  findReplacementTarget,
  isDuplicate,
  listMemories,
  searchMemories,
  updateMemory,
} from "./store/memoryStore";
import {
  DEFAULT_USER,
  type ChatRequest,
  type ChatResponse,
  type Env,
  type Memory,
} from "./types";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...CORS },
  });

const bad = (message: string, status = 400) => json({ error: message }, status);

async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

/** POST /api/chat — recall, reply, then learn from the message. */
async function handleChat(req: Request, env: Env): Promise<Response> {
  const body = await readJson<ChatRequest>(req);
  if (!body || typeof body.message !== "string" || !body.message.trim()) {
    return bad('Body must be JSON: {"agent": "agent1", "message": "..."}');
  }
  const message = body.message.trim().slice(0, 2000);
  const agent = (body.agent || "agent1").toString().slice(0, 40);
  const userId = body.user_id || DEFAULT_USER;
  const history = Array.isArray(body.history) ? body.history : [];

  const [recalled, known] = await Promise.all([
    searchMemories(env, userId, message, 4),
    listMemories(env, userId),
  ]);

  // Reply and fact extraction don't depend on each other, so run them together.
  const [reply, facts] = await Promise.all([
    respondWithMemory(env, agent, message, history, recalled),
    extractFacts(env, message, known.slice(0, 25)),
  ]);

  const saved: Memory[] = [];
  const updated: { id: string; fact: string }[] = [];

  for (const f of facts) {
    try {
      if (f.action === "update") {
        const target = await findReplacementTarget(env, userId, f.replaces, f.fact);
        if (target) {
          const m = await updateMemory(env, target.id, f.fact, f.category);
          if (m) updated.push({ id: m.id, fact: m.fact });
          continue;
        }
      }
      if (await isDuplicate(env, userId, f.fact)) continue;
      saved.push(await addMemory(env, userId, f.fact, f.category, agent));
    } catch (err) {
      console.error("saving fact failed:", f.fact, err);
    }
  }

  const out: ChatResponse = { reply, agent, recalled, saved, updated };
  return json(out);
}

/** POST /api/council — run multi-agent council, then learn from the message. */
async function handleCouncil(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ message?: string; agents?: string[]; user_id?: string }>(req);
  if (!body || typeof body.message !== "string" || !body.message.trim()) {
    return bad('Body must be JSON: {"message": "...", "agents"?: ["architect","pragmatist","critic"]}');
  }
  const message = body.message.trim().slice(0, 2000);
  const userId = body.user_id || DEFAULT_USER;

  const [recalled, known] = await Promise.all([
    searchMemories(env, userId, message, 4),
    listMemories(env, userId),
  ]);

  const [council, facts] = await Promise.all([
    runCouncil(env, message, recalled, body.agents),
    extractFacts(env, message, known.slice(0, 25)),
  ]);

  const saved: Memory[] = [];
  const updated: { id: string; fact: string }[] = [];

  for (const f of facts) {
    try {
      if (f.action === "update") {
        const target = await findReplacementTarget(env, userId, f.replaces, f.fact);
        if (target) {
          const m = await updateMemory(env, target.id, f.fact, f.category);
          if (m) updated.push({ id: m.id, fact: m.fact });
          continue;
        }
      }
      if (await isDuplicate(env, userId, f.fact)) continue;
      saved.push(await addMemory(env, userId, f.fact, f.category, "council"));
    } catch (err) {
      console.error("saving fact failed:", f.fact, err);
    }
  }

  return json({ ...council, recalled, saved, updated });
}

async function handleMemories(req: Request, env: Env, url: URL, parts: string[]): Promise<Response> {
  const userId = url.searchParams.get("user_id") || DEFAULT_USER;
  const sub = parts[2]; // /api/memories/<sub>

  // GET /api/memories/search?q=...
  if (sub === "search" && req.method === "GET") {
    const q = url.searchParams.get("q")?.trim();
    if (!q) return bad("Missing ?q=");
    const k = Math.min(Number(url.searchParams.get("k")) || 5, 20);
    return json({ query: q, results: await searchMemories(env, userId, q, k) });
  }

  // GET /api/memories  |  POST /api/memories
  if (!sub) {
    if (req.method === "GET") return json({ memories: await listMemories(env, userId) });
    if (req.method === "POST") {
      const b = await readJson<{ fact?: string; category?: string; source_agent?: string; user_id?: string }>(req);
      if (!b?.fact?.trim()) return bad('Body must be JSON: {"fact": "..."}');
      const m = await addMemory(
        env,
        b.user_id || userId,
        b.fact.trim().slice(0, 300),
        b.category || "general",
        b.source_agent || "api",
      );
      return json({ memory: m }, 201);
    }
    return bad("Method not allowed", 405);
  }

  // /api/memories/:id
  const id = sub;
  if (req.method === "PUT" || req.method === "PATCH") {
    const b = await readJson<{ fact?: string; category?: string }>(req);
    if (!b?.fact?.trim()) return bad('Body must be JSON: {"fact": "..."}');
    const m = await updateMemory(env, id, b.fact.trim().slice(0, 300), b.category);
    return m ? json({ memory: m }) : bad("Not found", 404);
  }
  if (req.method === "DELETE") {
    return (await deleteMemory(env, id)) ? json({ deleted: id }) : bad("Not found", 404);
  }
  return bad("Method not allowed", 405);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname.startsWith("/api/")) {
      const parts = url.pathname.split("/").filter(Boolean); // ["api","memories",":id"]
      try {
        if (parts[1] === "health") return json({ ok: true, time: new Date().toISOString() });
        if (parts[1] === "chat" && req.method === "POST") return await handleChat(req, env);
        if (parts[1] === "council" && req.method === "POST") return await handleCouncil(req, env);
        if (parts[1] === "memories") return await handleMemories(req, env, url, parts);
        return bad("Not found", 404);
      } catch (err) {
        console.error(err);
        return bad(err instanceof Error ? err.message : "Internal error", 500);
      }
    }

    // Everything else is the static demo UI in ./public
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

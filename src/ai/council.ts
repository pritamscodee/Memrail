import { runChat } from "./llm";
import type { Env, RecalledMemory } from "../types";

export interface CouncilCandidate {
  agent: string;
  role: string;
  reply: string;
}

export interface CouncilBest extends CouncilCandidate {
  reason: string;
}

export interface CouncilResult {
  best: CouncilBest;
  candidates: CouncilCandidate[];
}

interface AgentPersona {
  role: string;
  guidance: string;
}

const PERSONAS: Record<string, AgentPersona> = {
  architect: {
    role: "Systems Architect",
    guidance: "Focus on clean structure, scalability, and long-term trade-offs.",
  },
  pragmatist: {
    role: "Pragmatic Builder",
    guidance: "Focus on the simplest, fastest, most practical approach that works right now.",
  },
  critic: {
    role: "Critical Reviewer",
    guidance: "Spot risks, edge cases, hidden assumptions, and what could go wrong—then suggest how to guard against them.",
  },
};

export const DEFAULT_COUNCIL_AGENTS = ["architect", "pragmatist", "critic"] as const;
const MAX_AGENTS = 4;

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    winner_index: { type: "integer" },
    reason: { type: "string" },
  },
  required: ["winner_index", "reason"],
};

function prettyAgent(name: string): string {
  const m = /^agent[\s_-]?(\d+)$/i.exec(name.trim());
  return m ? `Agent ${m[1]}` : name.trim();
}

function getPersona(agent: string): AgentPersona {
  const key = agent.trim().toLowerCase();
  return (
    PERSONAS[key] ?? {
      role: prettyAgent(agent),
      guidance: "Give a clear, direct, and helpful answer tailored to the user.",
    }
  );
}

function formatMemories(recalled: RecalledMemory[]): string {
  if (!recalled.length) return "(no relevant memories yet)";
  return recalled
    .map((m, i) => `${i + 1}. ${m.fact} (learned by ${prettyAgent(m.source_agent || "unknown")})`)
    .join("\n");
}

function buildAgentSystem(agent: string, persona: AgentPersona, memoryBlock: string): string {
  return `You are ${prettyAgent(agent)} (${persona.role}), one member of an AI council sharing ONE long-term memory vault about the user.
${persona.guidance}

RECALLED MEMORIES (about the user, written in third person):
${memoryBlock}

Rules:
- Use relevant memories naturally when they apply to the user's question. Speak to the user as "you".
- Never invent facts about the user that are not in the list.
- Give your distinct perspective in 2 to 4 concise sentences. Plain text only, no markdown headings.`;
}

function buildJudgeSystem(): string {
  return `You are an impartial judge comparing candidate answers from an AI council for the same user question.
Return ONLY JSON: {"winner_index": integer, "reason": string}

Criteria:
1. Best uses the user's recalled memories accurately without inventing facts.
2. Most helpful, specific, and directly answers the user's question.
3. Clear and concise.

Set "winner_index" to the 1-based number of the best candidate, and "reason" to ONE short sentence explaining why it won.`;
}

/** Tolerantly parses {"winner_index": number, "reason": string} from judge output. */
export function parseJudgeVerdict(
  raw: string,
  candidateCount: number,
): { index: number; reason: string } {
  const fallback = { index: 0, reason: "Selected the clearest response for your question." };
  if (!raw || candidateCount <= 0) return fallback;

  const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
  let parsed: any = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return fallback;
      }
    }
  }

  const idx = Number(parsed?.winner_index);
  const validIdx = Number.isInteger(idx) && idx >= 1 && idx <= candidateCount ? idx - 1 : 0;
  const reason =
    typeof parsed?.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 240)
      : fallback.reason;
  return { index: validIdx, reason };
}

/**
 * Fans out a user message to multiple agents in parallel using the shared recalled memories,
 * then runs a JSON-Mode Judge call to pick the best response.
 */
export async function runCouncil(
  env: Env,
  message: string,
  recalled: RecalledMemory[],
  agents?: string[],
): Promise<CouncilResult> {
  const requested = (agents && agents.length ? agents : [...DEFAULT_COUNCIL_AGENTS])
    .map((a) => a.toString().trim().slice(0, 40))
    .filter(Boolean);
  const uniqueAgents = [...new Set(requested)].slice(0, MAX_AGENTS);
  const memoryBlock = formatMemories(recalled);

  // Wave 1: run all council agents in parallel.
  const settled = await Promise.allSettled(
    uniqueAgents.map(async (agent): Promise<CouncilCandidate> => {
      const persona = getPersona(agent);
      const reply = await runChat(
        env,
        [
          { role: "system", content: buildAgentSystem(agent, persona, memoryBlock) },
          { role: "user", content: message },
        ],
        { maxTokens: 250, temperature: 0.5 },
      );
      return { agent, role: persona.role, reply: reply.trim() };
    }),
  );

  const candidates: CouncilCandidate[] = [];
  for (const res of settled) {
    if (res.status === "fulfilled" && res.value.reply) {
      candidates.push(res.value);
    }
  }

  if (candidates.length === 0) {
    const fallback: CouncilCandidate = {
      agent: uniqueAgents[0] || "council",
      role: "Council",
      reply: "Sorry, the council is having trouble replying right now. Please try again in a moment.",
    };
    return {
      best: { ...fallback, reason: "Fallback response after model errors." },
      candidates: [],
    };
  }

  if (candidates.length === 1) {
    return {
      best: { ...candidates[0], reason: "Only available council response." },
      candidates,
    };
  }

  // Wave 2: judge picks the strongest candidate.
  const candidateBlock = candidates
    .map((c, i) => `[${i + 1}] ${prettyAgent(c.agent)} (${c.role}):\n${c.reply}`)
    .join("\n\n");

  let verdict = { index: 0, reason: "Selected the clearest response for your question." };
  try {
    const raw = await runChat(
      env,
      [
        { role: "system", content: buildJudgeSystem() },
        {
          role: "user",
          content: `RECALLED MEMORIES:\n${memoryBlock}\n\nUSER QUESTION:\n${message}\n\nCANDIDATES:\n${candidateBlock}`,
        },
      ],
      { maxTokens: 160, temperature: 0, jsonSchema: JUDGE_SCHEMA },
    );
    verdict = parseJudgeVerdict(raw, candidates.length);
  } catch (err) {
    console.error("council judge failed, defaulting to first candidate:", err);
  }

  const winner = candidates[verdict.index];
  return {
    best: { ...winner, reason: verdict.reason },
    candidates,
  };
}

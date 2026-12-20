import { runChat } from "./llm";
import type { Env, ExtractedFact, Memory } from "../types";

export const CATEGORIES = [
  "identity",
  "preference",
  "work",
  "education",
  "location",
  "relationship",
  "goal",
  "schedule",
  "general",
] as const;

const MAX_FACTS = 10;

/** Workers AI JSON Mode schema. A top-level object is more reliable than a bare array. */
const FACT_SCHEMA = {
  type: "object",
  properties: {
    facts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fact: { type: "string" },
          category: { type: "string", enum: [...CATEGORIES] },
          action: { type: "string", enum: ["new", "update"] },
          replaces_id: { type: "integer" },
        },
        required: ["fact", "category", "action"],
      },
    },
  },
  required: ["facts"],
};

const SYSTEM = `You maintain a long-term memory about the USER. From ONE user message, extract durable facts about the user.

Output JSON: {"facts": [{"fact": string, "category": string, "action": "new" | "update", "replaces_id": number?}]}

WHAT TO SAVE
- Durable facts about the user: name, job, employer, studies, where they live, diet, likes/dislikes, hobbies, skills, projects, plans, goals, routines, and people in their life (family, partner, friends, pets).
- Accept facts whether written in first person ("I am..."), second person ("You are Rajat... your gym routine"), or third person (pasted bios/summaries).
- One atomic fact per item. Split long multi-fact paragraphs into separate atomic facts (up to 10).
- Write each fact as a short third-person sentence that starts with "User", e.g. "User is vegetarian", "User's sister Ananya is a doctor in Delhi".

WHAT TO SKIP (return {"facts": []})
- Questions and requests ("what should I eat?", "help me write an email").
- Greetings, thanks, small talk, compliments or complaints about the assistant.
- Temporary states ("I'm tired right now", "I'm hungry").
- Hypotheticals, jokes and things said about other people that are not about the user's life.

EXISTING MEMORIES are numbered. Compare against them:
- If the message CHANGES, UPDATES, or CONTRADICTS a memory (moved city, changed job, changed tastes/diet), output action "update" with "replaces_id" set to that memory's number, and write ONE clear temporal fact that keeps both the new state and the old state: "User currently <new> (previously <old>)".
- If a memory already says the same thing, do NOT output it.
- Otherwise use action "new" and omit replaces_id.

category must be one of: ${CATEGORIES.join(", ")}.

EXAMPLES

EXISTING MEMORIES: (none yet)
USER MESSAGE: Hey! I'm Priya, I work as a data analyst at Flipkart.
{"facts":[{"fact":"User's name is Priya","category":"identity","action":"new"},{"fact":"User works as a data analyst at Flipkart","category":"work","action":"new"}]}

EXISTING MEMORIES:
[1] User's name is Priya
[2] User lives in Bangalore
USER MESSAGE: Big news, I relocated to Mumbai last month!
{"facts":[{"fact":"User currently lives in Mumbai (previously lived in Bangalore)","category":"location","action":"update","replaces_id":2}]}

EXISTING MEMORIES:
[1] User likes ice cream and chocolate
USER MESSAGE: I liked ice cream and chocolate, but now I am fond of dark chocolate and pizza.
{"facts":[{"fact":"User currently likes dark chocolate and pizza (previously liked ice cream and chocolate)","category":"preference","action":"update","replaces_id":1}]}

EXISTING MEMORIES:
[1] User is vegan
USER MESSAGE: I gave up being vegan, I eat chicken now.
{"facts":[{"fact":"User currently eats chicken and is no longer vegan (previously was vegan)","category":"preference","action":"update","replaces_id":1}]}

EXISTING MEMORIES:
[1] User lives in Mumbai
USER MESSAGE: Can you suggest a good movie? I'm so bored right now.
{"facts":[]}

EXISTING MEMORIES:
[1] User lives in Mumbai
USER MESSAGE: Thanks, you're the best assistant ever!
{"facts":[]}

EXISTING MEMORIES: (none yet)
USER MESSAGE: My brother Arjun is studying medicine and we have a dog called Bruno.
{"facts":[{"fact":"User's brother Arjun is studying medicine","category":"relationship","action":"new"},{"fact":"User has a dog called Bruno","category":"relationship","action":"new"}]}

EXISTING MEMORIES: (none yet)
USER MESSAGE: You are Sam, a CS student in Delhi with interests in robotics and chess, building a startup while keeping a daily running routine.
{"facts":[{"fact":"User's name is Sam","category":"identity","action":"new"},{"fact":"User is a CS student","category":"education","action":"new"},{"fact":"User lives in Delhi","category":"location","action":"new"},{"fact":"User is interested in robotics and chess","category":"preference","action":"new"},{"fact":"User is building a startup","category":"work","action":"new"},{"fact":"User has a daily running routine","category":"schedule","action":"new"}]}`;

/** Finds the first JSON array in a string, tolerating fences or chatter around it. */
export function parseFactArray(raw: string): unknown[] {
  if (!raw) return [];
  const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
  try {
    const direct = JSON.parse(cleaned);
    if (Array.isArray(direct)) return direct;
    if (direct && Array.isArray((direct as any).facts)) return (direct as any).facts;
  } catch {
    /* fall through to bracket scan */
  }
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start !== -1 && end > start) {
    try {
      const sliced = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(sliced)) return sliced;
    } catch {
      /* give up */
    }
  }
  return [];
}

/** Phrases that signal a temporary state or chatter rather than a durable fact. */
const JUNK_PATTERNS = [
  /\?\s*$/, // questions
  /\b(right now|at the moment|tonight|this moment)\b/i,
  /\b(the|this|you|your) (assistant|chatbot|bot)\b/i, // opinions about the assistant (not "User is a lab assistant")
  /\buser (asked|wants to know|is asking|said hello|greeted)\b/i,
];

export function isJunkFact(fact: string): boolean {
  if (!/^user\b/i.test(fact)) return true; // must be a statement about the user
  return JUNK_PATTERNS.some((re) => re.test(fact));
}

/** Validates one model item and maps replaces_id back to the exact stored fact text. */
export function normalise(item: any, existing: Pick<Memory, "fact">[]): ExtractedFact | null {
  if (!item || typeof item.fact !== "string") return null;
  const fact = item.fact.trim().replace(/\s+/g, " ").replace(/\.$/, "");
  if (fact.length < 6 || fact.length > 300) return null;
  if (isJunkFact(fact)) return null;

  const category = (CATEGORIES as readonly string[]).includes(item.category)
    ? item.category
    : "general";

  let action: "new" | "update" = item.action === "update" ? "update" : "new";
  let replaces: string | undefined;
  if (action === "update") {
    const idx = Number(item.replaces_id);
    if (Number.isInteger(idx) && idx >= 1 && idx <= existing.length) {
      replaces = existing[idx - 1].fact;
    } else if (typeof item.replaces === "string" && item.replaces.trim()) {
      replaces = item.replaces.trim(); // tolerate the old text-based shape
    } else {
      action = "new"; // nothing valid to replace; store as a fresh fact
    }
  }
  // An "update" that restates the old memory word for word is a no-op.
  if (replaces && replaces.trim().toLowerCase() === fact.toLowerCase()) return null;

  return { fact, category, action, replaces };
}

export async function extractFacts(
  env: Env,
  userMessage: string,
  existing: Pick<Memory, "fact">[],
): Promise<ExtractedFact[]> {
  const known = existing.length
    ? existing.map((m, i) => `[${i + 1}] ${m.fact}`).join("\n")
    : "(none yet)";

  let raw = "";
  try {
    raw = await runChat(
      env,
      [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: `EXISTING MEMORIES:\n${known}\nUSER MESSAGE: ${userMessage}\nReturn ONLY valid JSON matching {"facts": [...]}.`,
        },
      ],
      { maxTokens: 900, temperature: 0 },
    );
  } catch (err) {
    console.error("extractFacts failed:", err);
    return [];
  }

  const seen = new Set<string>();
  const replaced = new Set<string>();
  const facts: ExtractedFact[] = [];
  for (const item of parseFactArray(raw)) {
    const f = normalise(item, existing);
    if (!f) continue;
    const key = f.fact.toLowerCase();
    if (seen.has(key)) continue;
    // Two updates targeting the same memory: keep the first, store the rest as new.
    if (f.replaces) {
      if (replaced.has(f.replaces)) {
        f.action = "new";
        f.replaces = undefined;
      } else {
        replaced.add(f.replaces);
      }
    }
    seen.add(key);
    facts.push(f);
  }
  return facts.slice(0, MAX_FACTS);
}

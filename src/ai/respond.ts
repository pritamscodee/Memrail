import { runChat } from "./llm";
import type { ChatMessage, Env, RecalledMemory } from "../types";

/** "agent1" -> "Agent 1", "my-bot" -> "my-bot". */
function prettyAgent(name: string): string {
  const m = /^agent[\s_-]?(\d+)$/i.exec(name.trim());
  return m ? `Agent ${m[1]}` : name;
}

function buildSystem(agent: string, recalled: RecalledMemory[]): string {
  const me = prettyAgent(agent);
  const memoryBlock = recalled.length
    ? recalled
        .map((m, i) => {
          const from = prettyAgent(m.source_agent || "unknown");
          const via = from === me ? "you learned this earlier" : `learned by ${from}`;
          return `${i + 1}. ${m.fact} (${via})`;
        })
        .join("\n")
    : "(no relevant memories yet)";

  return `You are ${me}, a friendly assistant. You share ONE long-term memory vault with other AI agents, so facts learned by any agent are available to you.

RECALLED MEMORIES (about the user, written in third person):
${memoryBlock}

Rules:
- If a memory is relevant to the message, use it naturally. When it was learned by a different agent, say so briefly, e.g. "Agent 1 mentioned you're vegetarian, so...". Speak to the user as "you".
- If a memory contains both current and previous states (e.g. "currently X (previously Y)"), clearly distinguish what is current vs. what they previously liked/lived, prioritizing the current state and mentioning the previous one when helpful or asked.
- Ignore memories that are not relevant to the message.
- Never invent facts about the user that are not listed above. If you need something you don't know, say you don't know it yet and ask.
- If the user just shared something about themselves, acknowledge it warmly; it will be saved to the shared memory automatically.
- Keep replies short: 1 to 3 sentences. No lists, no markdown.`;
}

/** Keeps only well-formed user/assistant turns from client-supplied history. */
function sanitiseHistory(history: ChatMessage[]): ChatMessage[] {
  return history
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim(),
    )
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
}

export async function respondWithMemory(
  env: Env,
  agent: string,
  message: string,
  history: ChatMessage[],
  recalled: RecalledMemory[],
): Promise<string> {
  try {
    const reply = await runChat(
      env,
      [
        { role: "system", content: buildSystem(agent, recalled) },
        ...sanitiseHistory(history),
        { role: "user", content: message },
      ],
      { maxTokens: 300, temperature: 0.4 },
    );
    return reply.trim() || fallbackReply(recalled);
  } catch (err) {
    console.error("respondWithMemory failed:", err);
    return fallbackReply(recalled);
  }
}

/** Never leave the UI with a blank bubble, even if every model call failed. */
function fallbackReply(recalled: RecalledMemory[]): string {
  return recalled.length
    ? `I'm having trouble replying right now, but here's what I remember: "${recalled[0].fact}".`
    : "Sorry, I'm having trouble replying right now. Please try again in a moment.";
}

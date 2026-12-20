export interface Env {
  AI: Ai;
  DB: D1Database;
  VECTORIZE: Vectorize;
  ASSETS: Fetcher;
}

export interface Memory {
  id: string;
  user_id: string;
  fact: string;
  category: string;
  source_agent: string;
  created_at: string;
}

export interface ExtractedFact {
  fact: string;
  category: string;
  /** "new" = add it; "update" = replaces an older, contradicting fact */
  action: "new" | "update";
  /** Plain-text of the older fact this one replaces (only when action = update) */
  replaces?: string;
}

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface ChatRequest {
  user_id?: string;
  /** "agent1" | "agent2" | any string, so any external agent can connect */
  agent: string;
  message: string;
  history?: ChatMessage[];
}

export interface RecalledMemory extends Memory {
  score: number;
}

export interface ChatResponse {
  reply: string;
  agent: string;
  recalled: RecalledMemory[];
  saved: Memory[];
  updated: { id: string; fact: string }[];
}

export const DEFAULT_USER = "demo-user";
export const CHAT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const FALLBACK_MODEL = "@cf/meta/llama-3.1-8b-instruct";
export const EMBED_MODEL = "@cf/baai/bge-base-en-v1.5";

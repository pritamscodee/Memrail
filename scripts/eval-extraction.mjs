#!/usr/bin/env node
// Extraction eval for the AI pipeline (Member 2).
// Usage:  node scripts/eval-extraction.mjs [baseUrl] [--keep]
//   baseUrl defaults to http://localhost:8787 (npx wrangler dev --remote)
//   --keep  leaves the eval memories in place (by default they're deleted)
// Uses an isolated user_id so the demo vault is never touched.

const args = process.argv.slice(2);
const BASE = (args.find((a) => !a.startsWith("--")) || "http://localhost:8787").replace(/\/$/, "");
const KEEP = args.includes("--keep");
const USER = "eval-m2";

/**
 * Each case runs in order against the same user, so later cases see earlier memories.
 *  saved:   [min, max] number of new memories
 *  updated: exact number of updated memories
 *  match:   regexes that must each match at least one saved/updated fact
 *  recall:  regex that must match at least one recalled memory
 */
const CASES = [
  { agent: "agent1", msg: "Hi! I'm Rajat, a backend engineer at a fintech startup.",
    saved: [2, 3], updated: 0, match: [/rajat/i, /engineer|fintech/i] },
  { agent: "agent1", msg: "I'm vegetarian and I live in Kolkata.",
    saved: [2, 2], updated: 0, match: [/vegetarian/i, /kolkata/i] },
  { agent: "agent1", msg: "What's the weather like today?",
    saved: [0, 0], updated: 0 },
  { agent: "agent1", msg: "Ugh, I'm so tired right now lol",
    saved: [0, 0], updated: 0 },
  { agent: "agent2", msg: "I just moved to Pune last week.",
    saved: [0, 0], updated: 1, match: [/pune/i] },
  { agent: "agent2", msg: "My sister Ananya is a doctor in Delhi.",
    saved: [1, 2], updated: 0, match: [/ananya|sister/i] },
  { agent: "agent1", msg: "You're honestly a great assistant!",
    saved: [0, 0], updated: 0 },
  { agent: "agent1", msg: "I started eating fish again, so I'm not vegetarian anymore.",
    saved: [0, 1], updated: 1, match: [/fish|not vegetarian|no longer vegetarian/i] },
  { agent: "agent2", msg: "What should I cook for dinner tonight?",
    saved: [0, 0], updated: 0, recall: /fish|vegetarian/i },
];

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 200)}`);
  return data;
}

async function wipe() {
  const { memories = [] } = await api("GET", `/api/memories?user_id=${USER}`);
  for (const m of memories) await api("DELETE", `/api/memories/${m.id}`);
  return memories.length;
}

function check(c, r) {
  const problems = [];
  const saved = r.saved ?? [];
  const updated = r.updated ?? [];
  const [min, max] = c.saved;
  if (saved.length < min || saved.length > max) problems.push(`saved ${saved.length}, want ${min}-${max}`);
  if (updated.length !== c.updated) problems.push(`updated ${updated.length}, want ${c.updated}`);
  const facts = [...saved, ...updated].map((f) => f.fact);
  for (const re of c.match ?? []) {
    if (!facts.some((f) => re.test(f))) problems.push(`no fact matches ${re}`);
  }
  if (c.recall && !(r.recalled ?? []).some((m) => c.recall.test(m.fact))) {
    problems.push(`no recalled memory matches ${c.recall}`);
  }
  return problems;
}

async function main() {
  console.log(`Eval against ${BASE} as user "${USER}"\n`);
  await api("GET", "/api/health");
  const old = await wipe();
  if (old) console.log(`(cleared ${old} leftover eval memories)\n`);

  let pass = 0;
  for (const [i, c] of CASES.entries()) {
    const t0 = Date.now();
    let r, problems;
    try {
      r = await api("POST", "/api/chat", { agent: c.agent, message: c.msg, user_id: USER });
      problems = check(c, r);
    } catch (err) {
      problems = [String(err.message || err)];
    }
    const ok = problems.length === 0;
    if (ok) pass++;
    const ms = Date.now() - t0;
    console.log(`${ok ? "PASS" : "FAIL"}  #${i + 1} [${c.agent}] "${c.msg}"  (${ms}ms)`);
    if (r) {
      for (const s of r.saved ?? []) console.log(`        + saved:   ${s.fact}  [${s.category}]`);
      for (const u of r.updated ?? []) console.log(`        ~ updated: ${u.fact}`);
      for (const m of r.recalled ?? []) console.log(`        < recall:  ${m.fact}  (${m.source_agent}, ${m.score?.toFixed?.(2)})`);
      console.log(`        reply:     ${(r.reply ?? "").replace(/\s+/g, " ").slice(0, 160)}`);
    }
    for (const p of problems) console.log(`        !! ${p}`);
  }

  console.log(`\n${pass}/${CASES.length} passed`);
  const { memories = [] } = await api("GET", `/api/memories?user_id=${USER}`);
  console.log(`\nFinal vault for ${USER}:`);
  for (const m of memories) console.log(`  - ${m.fact}  [${m.category}, via ${m.source_agent}]`);

  if (!KEEP) console.log(`\n(cleaned up ${await wipe()} eval memories)`);
  process.exit(pass === CASES.length ? 0 : 1);
}

main().catch((err) => {
  console.error("Eval aborted:", err.message || err);
  process.exit(2);
});

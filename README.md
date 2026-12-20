# Unified Memory

One shared long-term memory for every AI agent. Tell Agent 1 a fact, and Agent 2 already knows it.

**Live demo:** https://unified-memory.rajat-chakraborty-xii.workers.dev

## How it works

1. A chat message arrives at `/api/chat` from any agent.
2. The message is embedded and the top matching memories are recalled from the vault.
3. The agent replies with those memories injected into its prompt.
4. In parallel, an LLM extracts new or changed facts about the user. Changed facts update the old memory instead of duplicating it.
5. Facts are saved to D1 and indexed in Vectorize, so every other agent can recall them.

## Cloudflare products used

| Product | Binding | Purpose |
| --- | --- | --- |
| Workers | `main` | API router and static hosting of the demo UI |
| Workers AI | `AI` | Chat, fact extraction and embeddings |
| D1 | `DB` | Source of truth for memories |
| Vectorize | `VECTORIZE` | Semantic search over memory embeddings (768-dim, cosine) |
| Static Assets | `ASSETS` | Serves `public/` |

## Workers AI models

- `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for replies and fact extraction (falls back to `@cf/meta/llama-3.1-8b-instruct`)
- `@cf/baai/bge-base-en-v1.5` for embeddings

## Libraries and tools

TypeScript, Wrangler, `@cloudflare/workers-types`. No runtime dependencies.

## Connect any agent

```bash
curl -X POST https://unified-memory.rajat-chakraborty-xii.workers.dev/api/chat \
  -H "content-type: application/json" \
  -d '{"agent":"my-agent","message":"I am vegetarian and I live in Kolkata"}'

curl "https://unified-memory.rajat-chakraborty-xii.workers.dev/api/memories/search?q=what+should+I+eat"
```

## API

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/chat` | `{agent, message, history?, user_id?}` returns `{reply, recalled, saved, updated}` |
| POST | `/api/council` | `{message, agents?, user_id?}` runs parallel council + judge; returns `{best, candidates, recalled, saved, updated}` |
| GET | `/api/memories` | List the vault |
| POST | `/api/memories` | Add a memory manually: `{fact, category?, source_agent?}` |
| GET | `/api/memories/search?q=&k=` | Semantic search |
| PUT | `/api/memories/:id` | Edit a memory: `{fact, category?}` |
| DELETE | `/api/memories/:id` | Delete a memory |

## Run it yourself

```bash
npm install
npx wrangler d1 create unified-memory-db        # paste database_id into wrangler.jsonc
npx wrangler vectorize create memory-index --dimensions=768 --metric=cosine
npm run db:init
npm run deploy
```

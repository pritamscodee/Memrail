<p align="center">
  <img src="docs/banner.jpg" alt="Unified Memory — Shared Long-Term Memory for Every AI Agent" width="100%" />
</p>

<h1 align="center">🧠 Unified Memory (Memrail)</h1>

<p align="center">
  <a href="https://unified-memory.memrail.workers.dev">
    <img src="https://readme-typing-svg.demolab.com?font=Space+Mono&weight=700&size=20&duration=2600&pause=900&color=111111&background=FFD93D&center=true&vCenter=true&width=740&lines=Tell+Agent+1.+Agent+2+Already+Knows.;Cloudflare+Workers+AI+%C2%B7+D1+%C2%B7+Vectorize+%C2%B7+Static+Assets;Temporal+Updates+%C2%B7+Multi-Agent+Council+%C2%B7+Live+Memory+Graph" alt="Unified Memory Typing Banner" />
  </a>
</p>

<p align="center">
  <a href="https://unified-memory.memrail.workers.dev"><img src="https://img.shields.io/badge/Live_Demo-memrail.workers.dev-6BCB77?style=for-the-badge&logo=cloudflare&logoColor=111111" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Cloudflare-Workers_AI-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white" alt="Cloudflare Workers AI" />
  <img src="https://img.shields.io/badge/LLM-Llama_3.3_70B-4D96FF?style=for-the-badge&logo=meta&logoColor=white" alt="Llama 3.3 70B" />
  <img src="https://img.shields.io/badge/Database-D1_%2B_Vectorize-FFD93D?style=for-the-badge&logo=cloudflare&logoColor=111111" alt="D1 and Vectorize" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Motion-GSAP_3-88CE02?style=for-the-badge&logo=greensock&logoColor=111111" alt="GSAP 3" />
</p>

<p align="center">
  <img src="https://img.shields.io/github/last-commit/pritamscodee/Memrail?style=flat-square&color=6BCB77" alt="Last Commit" />
  <img src="https://img.shields.io/github/repo-size/pritamscodee/Memrail?style=flat-square&color=4D96FF" alt="Repo Size" />
  <img src="https://img.shields.io/github/stars/pritamscodee/Memrail?style=flat-square&color=FFD93D" alt="GitHub Stars" />
</p>

<p align="center">
  <a href="#-live-demo--product-screenshots">🎬 Screenshots</a> ·
  <a href="#-the-problem">🔥 Problem</a> ·
  <a href="#-what-we-built">🛠️ Features</a> ·
  <a href="#%EF%B8%8F-app-workflow-how-it-works">⚙️ Workflow</a> ·
  <a href="#-technologies--tools-used">🧰 Tech Stack</a> ·
  <a href="#-connect-any-agent">🔌 API</a> ·
  <a href="#-run-it-yourself">🚀 Run Locally</a>
</p>

---

## 🎬 Live Demo & Product Screenshots

| Deliverable | Link |
| --- | --- |
| **Live App (Cloudflare Edge)** | **https://unified-memory.memrail.workers.dev** |
| **Health Check** | [GET /api/health](https://unified-memory.memrail.workers.dev/api/health) |
| **Prize Track** | **Best Use of Cloudflare** (Workers + Workers AI + D1 + Vectorize + Static Assets) |

### 3-Column Playground — Tell Agent 1, Watch the Vault Update, Ask Agent 2

<p align="center">
  <img src="docs/screenshot-playground.png" alt="Unified Memory 3-Column Playground with Agent 1, Live Vault, and Agent 2" width="100%" />
</p>

### Dashboard Views (Real Live Screenshots)

<table>
  <tr>
    <td align="center" width="50%">
      <strong>Interactive Memory Graph (Draggable Nodes + Inspector)</strong><br/><br/>
      <img src="docs/screenshot-graph.png" alt="Interactive Memory Graph" width="100%" />
    </td>
    <td align="center" width="50%">
      <strong>Multi-Agent Council (3 Parallel Agents + JSON-Mode Judge)</strong><br/><br/>
      <img src="docs/screenshot-council.png" alt="Multi-Agent Council and Judge Winner" width="100%" />
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <strong>Home Dashboard &amp; Live Telemetry</strong><br/><br/>
      <img src="docs/screenshot-home.png" alt="Home Overview Dashboard" width="100%" />
    </td>
    <td align="center" width="50%">
      <strong>Connect Any External Agent (cURL / JS / Python)</strong><br/><br/>
      <img src="docs/screenshot-api.png" alt="Connect Any Agent API Card" width="100%" />
    </td>
  </tr>
</table>

---

## 🔥 The Problem

Every AI agent starts from scratch. Tell one agent your preferences, location, or project context — switch to a second agent, and you have to repeat yourself all over again. Worse, when your facts change (*"I moved from Kolkata to Pune"*, *"I used to like ice cream, now I prefer dark chocolate and pizza"*), naive vector stores keep stale duplicates and confuse the model.

---

## 🛠️ What We Built

**Unified Memory** is a shared long-term memory layer running natively on **Cloudflare's edge** that any AI agent can read from and write to over plain HTTP:

- **Cross-Agent Recall (`POST /api/chat`):** Agent 1 and Agent 2 have completely separate chat histories, yet both recall the exact same Memory Vault — and explicitly name which agent learned each fact (*"Agent 1 mentioned you currently live in Pune..."*).
- **Temporal, Contradiction-Aware Updates (`src/ai/extract.ts`):** Extracts durable facts in parallel, skips small talk/junk, and updates contradictions **in place** while preserving history: `"User currently lives in Pune (previously lived in Kolkata)"`.
- **Multi-Agent Council + Judge (`POST /api/council`):** Fans out one prompt to **Architect**, **Pragmatist**, and **Critic** in parallel using your shared Memory Vault, then runs a **JSON-Mode Judge** to pick the best answer and explain why.
- **Interactive Memory Graph (`Graph` view):** Live Neo-Brutalist SVG graph linking `User → Category Hubs → Memory Facts` with draggable nodes, recalled highlights, agent filtering, and a live Node Inspector.
- **Per-Browser Private Vault + Phone Sync QR Handoff:** Every visitor gets an isolated session vault automatically — and clicking **📱 Phone Sync** generates a QR code (`/?session=<id>`) with 4-second live auto-sync so you can monitor an agentic workflow from your phone while away from your laptop.

---

## ⚙️ App Workflow (How It Works)

<p align="center">
  <img src="docs/workflow.jpg" alt="Unified Memory 4-Stage App Workflow Architecture" width="100%" />
</p>

```mermaid
flowchart LR
    U[User Message] --> W[Cloudflare Worker Router]
    W --> E["Embed Query\n(bge-base-en-v1.5 · 768d)"]
    E --> V["Semantic Recall\n(Vectorize + D1 Fallback)"]
    V --> P1["Agent Reply\n(Llama 3.3 70B)"]
    U --> P2["Parallel Fact Extractor\n(Llama 3.3 70B)"]
    P2 --> D{"New or\nContradiction?"}
    D -->|New Fact| S1["Insert into D1\n+ Upsert Vectorize"]
    D -->|Contradiction| S2["Temporal Update in D1\ncurrently X (previously Y)"]
    S1 --> A2["Instantly Recalled by\nAgent 2 & Council"]
    S2 --> A2
```

### Request Lifecycle (`POST /api/chat` & `POST /api/council`)

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Neo-Brutalist Dashboard
    participant Worker as Cloudflare Worker (src/index.ts)
    participant AI as Workers AI (Llama 3.3 70B + BGE)
    participant Store as D1 + Vectorize

    User->>UI: "I liked ice cream, now I prefer dark chocolate. Moved to Pune."
    UI->>Worker: POST /api/chat { user_id, agent: "agent1", message }
    Worker->>AI: Embed message (bge-base-en-v1.5, 768-dim)
    Worker->>Store: Semantic search (Vectorize + recent D1 cosine)
    par Parallel LLM Execution
        Worker->>AI: respondWithMemory(agent1, recalled)
    and
        Worker->>AI: extractFacts(message, numbered existing memories)
    end
    Worker->>Store: Update contradicted rows in D1 + re-index Vectorize
    Worker-->>UI: { reply, recalled, saved, updated }
    UI-->>User: Live Vault + Memory Graph update immediately

    User->>UI: Ask Agent 2: "What do I like & where do I live?"
    UI->>Worker: POST /api/chat { user_id, agent: "agent2", message }
    Worker->>Store: Recall updated temporal memories
    Worker->>AI: Agent 2 replies citing Agent 1's learned facts
    Worker-->>UI: Cross-agent recall + highlighted memory pills
```

---

## 🧰 Technologies & Tools Used

### Cloudflare Platform (5 Products in One Worker)

| Product | Binding | Role in Unified Memory |
| --- | --- | --- |
| **Cloudflare Workers** | `main` (`src/index.ts`) | Edge API router, CORS, parallel orchestration |
| **Workers AI** | `AI` | Chat replies, fact extraction, council judge, and embeddings |
| **Cloudflare D1** | `DB` (`unified-memory-db`) | Relational source of truth + recent cosine fallback |
| **Cloudflare Vectorize** | `VECTORIZE` (`memory-index`) | 768-dim cosine semantic vector index |
| **Static Assets** | `ASSETS` (`./public`) | Hosts the zero-build Neo-Brutalist dashboard |

### AI Models (100% Native Workers AI — Zero External API Keys)

| Model | Purpose |
| --- | --- |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Agent replies, parallel fact extraction, Council personas & Judge |
| `@cf/meta/llama-3.1-8b-instruct` | Automatic fallback model if 70B times out or errors |
| `@cf/baai/bge-base-en-v1.5` | 768-dimensional semantic text embeddings |

### Frontend, Design & Dev Tools

| Category | Tools Used |
| --- | --- |
| **Backend & Types** | TypeScript 5.6, Wrangler 4, `@cloudflare/workers-types` (zero runtime npm deps) |
| **Frontend & UI** | Vanilla HTML5, CSS3 (Neo-Brutalist design tokens), Vanilla ES6 JS, SVG Memory Graph |
| **Typography & Motion** | Google Fonts (`Space Grotesk`, `Space Mono`, `Silkscreen`), GSAP 3 |
| **Quality & Eval** | Custom 9-sentence live extraction eval (`scripts/eval-extraction.mjs` — **9/9 passing**) |

---

## 🔌 Connect Any Agent

No SDK lock-in — any external agent, CLI, or workflow can share the exact same vault:

```bash
# 1. Chat & auto-extract memories
curl -X POST https://unified-memory.memrail.workers.dev/api/chat \
  -H "content-type: application/json" \
  -d '{"user_id":"my-session","agent":"my-agent","message":"I am vegetarian and live in Pune"}'

# 2. Semantic recall from any other agent
curl "https://unified-memory.memrail.workers.dev/api/memories/search?user_id=my-session&q=what+should+I+eat"

# 3. Ask the 3-agent Council + JSON-Mode Judge
curl -X POST https://unified-memory.memrail.workers.dev/api/council \
  -H "content-type: application/json" \
  -d '{"user_id":"my-session","message":"Plan my dinner tonight"}'
```

### API Reference

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check (`{ ok, time }`) |
| `POST` | `/api/chat` | `{ agent, message, history?, user_id? }` → `{ reply, agent, recalled, saved, updated }` |
| `POST` | `/api/council` | `{ message, agents?, user_id? }` → `{ best, candidates, recalled, saved, updated }` |
| `GET` | `/api/memories` | List vault memories (`?user_id=...`) |
| `POST` | `/api/memories` | Add memory manually (`{ fact, category?, source_agent?, user_id? }`) |
| `GET` | `/api/memories/search` | Semantic search (`?q=...&k=5&user_id=...`) |
| `PUT` | `/api/memories/:id` | Edit memory fact/category & re-embed |
| `DELETE` | `/api/memories/:id` | Delete memory from D1 & Vectorize |

---

## 🚀 Run It Yourself

```bash
# 1. Clone & install
git clone https://github.com/pritamscodee/Memrail.git
cd Memrail
npm install

# 2. Provision Cloudflare D1 + Vectorize
npx wrangler login
npx wrangler d1 create unified-memory-db          # paste database_id into wrangler.jsonc
npx wrangler vectorize create memory-index --dimensions=768 --metric=cosine
npm run db:init

# 3. Deploy to Cloudflare Workers
npm run typecheck
npm run deploy

# 4. Run the 9-sentence live extraction eval
node scripts/eval-extraction.mjs https://unified-memory.memrail.workers.dev
```

---

## 👥 Team

Built with ⚡ on Cloudflare Workers during the hackathon:
- **Infra & API:** Cloudflare Workers, D1, Vectorize, REST endpoints (`src/index.ts`, `src/store/`)
- **AI Pipeline:** Llama 3.3 70B extraction, temporal contradiction updates, Council + Judge, eval suite (`src/ai/`, `scripts/`)
- **Dashboard & UX:** Neo-Brutalist + GSAP dashboard, interactive Memory Graph, Phone Sync QR (`public/`)

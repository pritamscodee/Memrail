(() => {
  function getUserId() {
    const key = "um_user_id";
    const fromUrl = new URLSearchParams(window.location.search).get("session")?.trim();
    if (fromUrl && /^[a-zA-Z0-9_-]{3,40}$/.test(fromUrl)) {
      localStorage.setItem(key, fromUrl);
      return { id: fromUrl, fromPhoneHandoff: true };
    }
    let id = localStorage.getItem(key);
    if (!id) {
      const rand = (window.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)).slice(0, 8);
      id = `user-${rand}`;
      localStorage.setItem(key, id);
    }
    return { id, fromPhoneHandoff: false };
  }

  const { id: USER_ID, fromPhoneHandoff: IS_HANDOFF } = getUserId();

  const state = {
    view: "home",
    memories: [],
    history: { agent1: [], agent2: [] },
    recalledIds: new Set(),
    freshIds: new Set(),
    recallCount: 0,
    latencies: [],
    editingId: null,
    selectedCategory: "all",
    sampleRunning: false,
    graph: { nodes: [], edges: [], selectedId: null, filterAgent: "all" },
  };

  const VIEW_TITLES = {
    home: "Home",
    playground: "Playground — 3-Column Demo",
    council: "Multi-Agent Council",
    memories: "Memory Vault",
    graph: "Memory Graph",
    api: "API & Connect Any Agent",
  };

  const $ = (id) => document.getElementById(id);
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const el = $("toast");
    el.textContent = msg;
    el.className = "toast is-open" + (isError ? " is-error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-open"), 3000);
  }

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      cache: "no-store",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function popIn(el) {
    if (!el || !window.gsap || reducedMotion()) return;
    window.gsap.from(el, {
      scale: 0.92,
      y: 14,
      opacity: 0,
      duration: 0.3,
      ease: "back.out(1.6)",
      clearProps: "transform,opacity",
    });
  }

  /* ==================== NAVIGATION ==================== */

  function setView(name) {
    if (!VIEW_TITLES[name]) return;
    state.view = name;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("is-active"));
    const active = $(`view-${name}`);
    if (active) {
      active.classList.add("is-active");
      if (window.gsap && !reducedMotion()) {
        window.gsap.from(active, { y: 12, opacity: 0, duration: 0.25, ease: "power3.out", clearProps: "transform,opacity" });
      }
    }
    document.querySelectorAll(".nav-item[data-nav]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.nav === name);
    });
    $("pageCrumb").textContent = VIEW_TITLES[name];
    closeDrawer();

    if (name === "graph") renderGraph();
    if (name === "memories") renderMemoriesPage();
  }

  document.addEventListener("click", (e) => {
    const navBtn = e.target.closest("[data-nav]");
    if (navBtn) setView(navBtn.dataset.nav);
  });

  function closeDrawer() {
    $("sidebar").classList.remove("is-open");
    $("drawerBackdrop").classList.remove("is-open");
  }
  $("menuBtn").addEventListener("click", () => {
    $("sidebar").classList.toggle("is-open");
    $("drawerBackdrop").classList.toggle("is-open");
  });
  $("drawerBackdrop").addEventListener("click", closeDrawer);

  // Global search jumps to Memories view
  $("globalSearch").addEventListener("input", (e) => {
    $("memSearchInput").value = e.target.value;
    if (state.view !== "memories" && e.target.value.trim()) setView("memories");
    renderMemoriesPage();
  });

  /* ==================== VAULT DATA & RENDERERS ==================== */

  async function loadVault() {
    try {
      const { memories = [] } = await api("GET", `/api/memories?user_id=${encodeURIComponent(USER_ID)}`);
      state.memories = memories;
      syncAllViews();
    } catch (err) {
      showToast(`Vault load failed: ${err.message}`, true);
    }
  }

  function syncAllViews() {
    const count = state.memories.length;
    $("navMemCount").textContent = String(count);
    $("kpiMemories").textContent = String(count);
    $("kpiRecalls").textContent = String(state.recallCount);
    $("playVaultCount").textContent = `${count} FACT${count === 1 ? "" : "S"}`;

    const agents = new Set(["agent1", "agent2", ...state.memories.map((m) => m.source_agent).filter(Boolean)]);
    $("kpiAgents").textContent = String(agents.size);

    if (state.latencies.length) {
      const avg = Math.round(state.latencies.reduce((a, b) => a + b, 0) / state.latencies.length);
      $("kpiLatency").textContent = `${avg}ms`;
    }

    renderHomeRecent();
    renderPlayVault();
    renderMemoriesPage();
    populateGraphAgentFilter();
    if (state.view === "graph") renderGraph();
  }

  function renderMemoryCard(m) {
    const isRecalled = state.recalledIds.has(m.id);
    const isFresh = state.freshIds.has(m.id);
    const isEditing = state.editingId === m.id;
    const cls = `mem-card${isRecalled ? " is-recalled" : ""}${isFresh ? " is-fresh" : ""}`;

    if (isEditing) {
      return `
        <div class="${cls}" data-id="${esc(m.id)}">
          <input class="input" id="edit-input-${esc(m.id)}" value="${esc(m.fact)}" style="margin-bottom:8px" />
          <div class="mem-footer">
            <span class="tag tag-cat">${esc(m.category || "general")}</span>
            <div class="mem-actions">
              <button class="btn btn-sm btn-green" data-mem-action="save-edit" data-id="${esc(m.id)}" type="button">Save</button>
              <button class="btn btn-sm btn-paper" data-mem-action="cancel-edit" type="button">Cancel</button>
            </div>
          </div>
        </div>`;
    }

    return `
      <div class="${cls}" data-id="${esc(m.id)}">
        <div class="mem-fact">${esc(m.fact)}</div>
        <div class="mem-footer">
          <div class="mem-tags">
            <span class="tag tag-cat">${esc(m.category || "general")}</span>
            <span class="tag tag-agent">${esc(m.source_agent || "api")}</span>
            ${isRecalled ? `<span class="tag tag-blue">RECALLED</span>` : ""}
          </div>
          <div class="mem-actions">
            <button class="btn btn-sm btn-paper" data-mem-action="edit" data-id="${esc(m.id)}" type="button">Edit</button>
            <button class="btn btn-sm btn-red" data-mem-action="delete" data-id="${esc(m.id)}" type="button">Del</button>
          </div>
        </div>
      </div>`;
  }

  function renderHomeRecent() {
    const el = $("homeRecentList");
    if (!state.memories.length) {
      el.innerHTML = `<div class="empty-box">No memories yet. Click <strong>▶ Try Sample Flow</strong> to populate the vault!</div>`;
      return;
    }
    el.innerHTML = state.memories
      .slice(0, 4)
      .map(
        (m) => `
        <div class="mem-card" style="padding:10px">
          <div class="mem-fact" style="margin-bottom:6px">${esc(m.fact)}</div>
          <div class="mem-tags">
            <span class="tag tag-cat">${esc(m.category || "general")}</span>
            <span class="tag tag-agent">${esc(m.source_agent || "api")}</span>
          </div>
        </div>`,
      )
      .join("");
  }

  function renderPlayVault() {
    const el = $("playVaultList");
    if (!state.memories.length) {
      el.innerHTML = `<div class="empty-box">Vault is empty. Tell Agent 1 a fact!</div>`;
      return;
    }
    el.innerHTML = state.memories.map(renderMemoryCard).join("");
  }

  function renderMemoriesPage() {
    const cats = ["all", ...new Set(state.memories.map((m) => m.category || "general"))];
    if (!cats.includes(state.selectedCategory)) state.selectedCategory = "all";

    $("memCatChips").innerHTML = cats
      .map(
        (c) =>
          `<button class="filter-chip${state.selectedCategory === c ? " is-active" : ""}" data-cat="${esc(c)}" type="button">${esc(c)}</button>`,
      )
      .join("");

    const q = ($("memSearchInput").value || "").trim().toLowerCase();
    const filtered = state.memories.filter((m) => {
      if (state.selectedCategory !== "all" && (m.category || "general") !== state.selectedCategory) return false;
      if (!q) return true;
      return (
        m.fact.toLowerCase().includes(q) ||
        (m.category || "").toLowerCase().includes(q) ||
        (m.source_agent || "").toLowerCase().includes(q)
      );
    });

    const grid = $("memoriesGrid");
    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-box" style="grid-column:1/-1">${
        q ? "No memories match that filter." : "No memories saved yet."
      }</div>`;
      return;
    }
    grid.innerHTML = filtered.map(renderMemoryCard).join("");
  }

  $("memCatChips").addEventListener("click", (e) => {
    const chip = e.target.closest("button[data-cat]");
    if (!chip) return;
    state.selectedCategory = chip.dataset.cat;
    renderMemoriesPage();
  });
  $("memSearchInput").addEventListener("input", renderMemoriesPage);

  // Unified Edit/Delete handler across Playground, Memories, and Graph Inspector
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-mem-action]");
    if (!btn) return;
    const action = btn.dataset.memAction;
    const id = btn.dataset.id;

    if (action === "edit") {
      state.editingId = id;
      renderPlayVault();
      renderMemoriesPage();
      const inp = $(`edit-input-${id}`);
      if (inp) { inp.focus(); inp.select(); }
      return;
    }
    if (action === "cancel-edit") {
      state.editingId = null;
      renderPlayVault();
      renderMemoriesPage();
      return;
    }
    if (action === "save-edit") {
      const inp = $(`edit-input-${id}`);
      const fact = inp?.value.trim();
      if (!fact) return;
      btn.disabled = true;
      try {
        await api("PUT", `/api/memories/${encodeURIComponent(id)}`, { fact });
        state.editingId = null;
        state.freshIds = new Set([id]);
        await loadVault();
        showToast("Updated in D1 + Vectorize");
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }
    if (action === "delete") {
      btn.disabled = true;
      try {
        await api("DELETE", `/api/memories/${encodeURIComponent(id)}`);
        state.memories = state.memories.filter((m) => m.id !== id);
        if (state.graph.selectedId === `mem:${id}`) {
          state.graph.selectedId = null;
          renderInspector(null);
        }
        syncAllViews();
        showToast("Memory deleted");
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
      }
    }
  });

  async function addManualMemory(fact, category = "general") {
    const { memory } = await api("POST", "/api/memories", {
      fact,
      category,
      source_agent: "manual",
      user_id: USER_ID,
    });
    state.freshIds = new Set(memory ? [memory.id] : []);
    state.recalledIds = new Set();
    await loadVault();
    showToast("Memory saved to vault");
  }

  $("playAddForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("playAddInput");
    const fact = inp.value.trim();
    if (!fact) return;
    $("playAddBtn").disabled = true;
    try {
      await addManualMemory(fact);
      inp.value = "";
    } catch (err) { showToast(err.message, true); }
    finally { $("playAddBtn").disabled = false; }
  });

  $("memAddForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("memAddInput");
    const fact = inp.value.trim();
    if (!fact) return;
    $("memAddBtn").disabled = true;
    try {
      await addManualMemory(fact, $("memAddCat").value);
      inp.value = "";
    } catch (err) { showToast(err.message, true); }
    finally { $("memAddBtn").disabled = false; }
  });

  $("playRefreshBtn").addEventListener("click", loadVault);
  $("memRefreshBtn").addEventListener("click", loadVault);
  $("graphRefreshBtn").addEventListener("click", loadVault);

  $("memClearBtn").addEventListener("click", async () => {
    if (!state.memories.length) return;
    $("memClearBtn").disabled = true;
    try {
      await Promise.all(state.memories.map((m) => api("DELETE", `/api/memories/${encodeURIComponent(m.id)}`)));
      state.memories = [];
      state.recalledIds.clear();
      state.freshIds.clear();
      syncAllViews();
      showToast("Vault cleared");
    } catch (err) { showToast(err.message, true); }
    finally { $("memClearBtn").disabled = false; }
  });

  /* ==================== PLAYGROUND CHAT ==================== */

  function appendMessage(agent, role, text, meta = {}) {
    const log = $(`chat-${agent}`);
    const empty = log.querySelector(".empty-box");
    if (empty) empty.remove();

    const div = document.createElement("div");
    div.className = `msg ${role === "user" ? "msg-user" : `msg-bot is-${agent}`}`;
    const label = role === "user" ? "You" : agent === "agent1" ? "Agent 1" : "Agent 2";
    const chips = [];
    for (const m of meta.recalled || []) chips.push(`<span class="chip chip-recall">↩ ${esc(m.fact)}</span>`);
    for (const s of meta.saved || []) chips.push(`<span class="chip chip-saved">+ ${esc(s.fact)}</span>`);
    for (const u of meta.updated || []) chips.push(`<span class="chip chip-updated">↻ ${esc(u.fact)}</span>`);

    div.innerHTML = `
      <div class="msg-meta"><span>${esc(label)}</span>${meta.ms ? `<span>${meta.ms}ms</span>` : ""}</div>
      <div>${esc(text)}</div>
      ${chips.length ? `<div class="msg-chips">${chips.join("")}</div>` : ""}
    `;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    popIn(div);
  }

  async function sendChat(agent, message) {
    const inp = $(`input-${agent}`);
    const btn = $(`send-${agent}`);
    const text = message.trim();
    if (!text) return null;

    appendMessage(agent, "user", text);
    const log = $(`chat-${agent}`);
    const typing = document.createElement("div");
    typing.className = `msg msg-bot is-${agent}`;
    typing.innerHTML = `<span class="typing">SEARCHING VAULT + THINKING...</span>`;
    log.appendChild(typing);
    log.scrollTop = log.scrollHeight;

    inp.disabled = true;
    btn.disabled = true;
    const t0 = performance.now();
    try {
      const data = await api("POST", "/api/chat", {
        agent,
        message: text,
        user_id: USER_ID,
        history: state.history[agent].slice(-6),
      });
      const ms = Math.round(performance.now() - t0);
      state.latencies.push(ms);
      typing.remove();

      appendMessage(agent, "assistant", data.reply, {
        recalled: data.recalled,
        saved: data.saved,
        updated: data.updated,
        ms,
      });
      state.history[agent].push({ role: "user", content: text }, { role: "assistant", content: data.reply });
      state.recalledIds = new Set((data.recalled || []).map((m) => m.id));
      state.freshIds = new Set([
        ...(data.saved || []).map((m) => m.id),
        ...(data.updated || []).map((m) => m.id),
      ]);
      if (data.recalled?.length) state.recallCount += data.recalled.length;
      // Immediately reflect saved/updated facts in the Live Vault before re-fetching
      for (const s of data.saved || []) {
        if (!state.memories.some((m) => m.id === s.id)) state.memories.unshift(s);
      }
      for (const u of data.updated || []) {
        const hit = state.memories.find((m) => m.id === u.id);
        if (hit) hit.fact = u.fact;
      }
      syncAllViews();
      await loadVault();
      return data;
    } catch (err) {
      typing.remove();
      appendMessage(agent, "assistant", `Error: ${err.message}`);
      showToast(err.message, true);
      return null;
    } finally {
      inp.disabled = false;
      btn.disabled = false;
    }
  }

  ["agent1", "agent2"].forEach((agent) => {
    $(`form-${agent}`).addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = $(`input-${agent}`);
      const msg = inp.value;
      inp.value = "";
      sendChat(agent, msg);
    });
  });

  document.querySelectorAll(".prompt-pill").forEach((pill) => {
    pill.addEventListener("click", () => sendChat(pill.dataset.agent, pill.dataset.msg));
  });

  /* ==================== PLAYGROUND SWITCH BAR ==================== */

  function setPlayPane(pane) {
    const ws = $("playWorkspace");
    const bar = $("playSwitchBar");
    if (!ws || !bar) return;

    bar.querySelectorAll(".switch-btn").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.pane === pane);
    });

    if (pane === "all") {
      ws.classList.remove("is-single");
      ws.querySelectorAll("[data-pane-card]").forEach((c) => c.classList.remove("is-hidden"));
    } else {
      ws.classList.add("is-single");
      ws.querySelectorAll("[data-pane-card]").forEach((c) => {
        const match = c.dataset.paneCard === pane;
        c.classList.toggle("is-hidden", !match);
        if (match) popIn(c);
      });
    }
  }

  $("playSwitchBar").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-pane]");
    if (btn) setPlayPane(btn.dataset.pane);
  });

  /* ==================== SAMPLE FLOW ==================== */

  async function runSampleFlow() {
    if (state.sampleRunning) return;
    state.sampleRunning = true;
    setView("playground");
    setPlayPane("agent1");
    const btns = [$("topSampleBtn"), $("homeSampleBtn"), $("playSampleBtn")];
    btns.forEach((b) => { if (b) { b.disabled = true; b.textContent = "⏳ Running..."; } });

    try {
      showToast("Step 1/3: Introducing yourself to Agent 1...");
      await sendChat("agent1", "Hi! I'm Rajat, I'm vegetarian and I live in Kolkata.");
      showToast("Step 2/3: Moving to Pune (contradiction update)...");
      await sendChat("agent1", "Actually, I just moved to Pune last week!");
      showToast("Step 3/3: Switching to Agent 2 — cross-agent recall!");
      setPlayPane("agent2");
      await sendChat("agent2", "What should I eat for dinner tonight?");
      showToast("Done! Switch to Live Vault or Graph to inspect.");
    } finally {
      state.sampleRunning = false;
      btns.forEach((b) => { if (b) { b.disabled = false; b.textContent = "▶ Try Sample Flow"; } });
    }
  }

  [$("topSampleBtn"), $("homeSampleBtn"), $("playSampleBtn")].forEach((b) => {
    if (b) b.addEventListener("click", runSampleFlow);
  });

  /* ==================== COUNCIL ==================== */

  $("councilInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("councilForm").requestSubmit();
    }
  });

  $("councilForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("councilBtn");
    const out = $("councilOutput");
    const message = $("councilInput").value.trim();
    if (!message) return;

    btn.disabled = true;
    btn.textContent = "⚡ Deliberating...";
    out.innerHTML = `<div class="empty-box"><span class="typing">RUNNING ARCHITECT + PRAGMATIST + CRITIC + JUDGE...</span></div>`;
    const t0 = performance.now();
    try {
      const data = await api("POST", "/api/council", { message, user_id: USER_ID });
      const ms = Math.round(performance.now() - t0);
      state.latencies.push(ms);
      const best = data.best;
      const candidates = data.candidates || [];
      const recallChips = (data.recalled || []).map((m) => `<span class="chip chip-recall">↩ ${esc(m.fact)}</span>`).join("");

      out.innerHTML = `
        <div class="council-winner" id="councilWinnerCard">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="sticker sticker-pink">★ JUDGE WINNER</span>
              <strong>${esc(best.agent.toUpperCase())} — ${esc(best.role)}</strong>
            </div>
            <span class="tag">${ms}ms</span>
          </div>
          <div style="font-weight:600">${esc(best.reply)}</div>
          <div class="council-reason">JUDGE REASON: ${esc(best.reason)}</div>
          ${recallChips ? `<div class="msg-chips">${recallChips}</div>` : ""}
        </div>
        <div class="council-grid">
          ${candidates
            .map((c) => {
              const win = c.agent === best.agent;
              return `
                <details class="candidate-card${win ? " is-winner" : ""}" open>
                  <summary><span>${esc(c.agent)} (${esc(c.role)})</span><span>${win ? "★" : "▾"}</span></summary>
                  <p>${esc(c.reply)}</p>
                </details>`;
            })
            .join("")}
        </div>`;
      popIn($("councilWinnerCard"));
      state.recalledIds = new Set((data.recalled || []).map((m) => m.id));
      if (data.recalled?.length) state.recallCount += data.recalled.length;
      // Immediately reflect saved/updated facts in the Live Vault before re-fetching
      for (const s of data.saved || []) {
        if (!state.memories.some((m) => m.id === s.id)) state.memories.unshift(s);
      }
      for (const u of data.updated || []) {
        const hit = state.memories.find((m) => m.id === u.id);
        if (hit) hit.fact = u.fact;
      }
      syncAllViews();
      await loadVault();
    } catch (err) {
      out.innerHTML = `<div class="empty-box">Council error: ${esc(err.message)}</div>`;
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ Ask";
    }
  });

  /* ==================== INTERACTIVE MEMORY GRAPH ==================== */

  function populateGraphAgentFilter() {
    const sel = $("graphFilterAgent");
    const agents = [...new Set(state.memories.map((m) => m.source_agent || "api"))];
    const prev = state.graph.filterAgent;
    sel.innerHTML = `<option value="all">All Agents</option>` + agents.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("");
    sel.value = agents.includes(prev) ? prev : "all";
    state.graph.filterAgent = sel.value;
  }

  $("graphFilterAgent").addEventListener("change", (e) => {
    state.graph.filterAgent = e.target.value;
    renderGraph();
  });
  $("graphResetBtn").addEventListener("click", () => renderGraph(true));

  function buildGraphData() {
    const W = 820;
    const H = 540;
    const cx = W / 2;
    const cy = H / 2;

    const mems =
      state.graph.filterAgent === "all"
        ? state.memories
        : state.memories.filter((m) => (m.source_agent || "api") === state.graph.filterAgent);

    const nodes = [{ id: "user", type: "user", label: USER_ID, x: cx, y: cy, r: 34, fill: "#FFD93D" }];
    const edges = [];

    const byCat = new Map();
    for (const m of mems) {
      const cat = m.category || "general";
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(m);
    }

    const cats = [...byCat.keys()];
    const catRadius = cats.length <= 2 ? 125 : 138;
    const memRadius = 228;

    cats.forEach((cat, ci) => {
      const angle = (ci / Math.max(cats.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const catId = `cat:${cat}`;
      const catX = cx + Math.cos(angle) * catRadius;
      const catY = cy + Math.sin(angle) * catRadius;
      nodes.push({ id: catId, type: "category", label: cat.toUpperCase(), count: byCat.get(cat).length, x: catX, y: catY, r: 24, fill: "#6BCB77" });
      edges.push({ from: "user", to: catId });

      const list = byCat.get(cat);
      const spread = Math.min(0.65, (Math.PI * 1.6) / Math.max(cats.length, 1));
      list.forEach((m, mi) => {
        const offset = list.length === 1 ? 0 : ((mi / (list.length - 1)) - 0.5) * spread;
        const ma = angle + offset;
        const mx = Math.max(70, Math.min(W - 70, cx + Math.cos(ma) * memRadius));
        const my = Math.max(46, Math.min(H - 46, cy + Math.sin(ma) * (memRadius * 0.88)));
        const recalled = state.recalledIds.has(m.id);
        const short = m.fact.replace(/^User('s)?\s+/i, "");
        nodes.push({
          id: `mem:${m.id}`,
          type: "memory",
          label: short.length > 26 ? short.slice(0, 25) + "…" : short,
          memory: m,
          x: mx,
          y: my,
          r: 20,
          fill: recalled ? "#4D96FF" : "#FFFFFF",
          recalled,
        });
        edges.push({ from: catId, to: `mem:${m.id}` });
      });
    });

    state.graph.nodes = nodes;
    state.graph.edges = edges;
  }

  function renderGraph() {
    buildGraphData();
    const svg = $("graphSvg");
    const { nodes, edges } = state.graph;
    $("graphStatsTag").textContent = `${nodes.length} NODES · ${edges.length} EDGES`;

    if (nodes.length <= 1) {
      svg.innerHTML = `
        <g transform="translate(410,245)">
          <rect x="-155" y="-42" width="310" height="84" rx="12" fill="#FFF4E0" stroke="#111" stroke-width="3" stroke-dasharray="6 4"/>
          <text x="0" y="-6" text-anchor="middle" font-size="14" font-weight="800" fill="#111">NO MEMORIES IN GRAPH YET</text>
          <text x="0" y="18" text-anchor="middle" font-size="12" font-weight="600" fill="#111">Run ▶ Sample Flow or add facts to see nodes live.</text>
        </g>`;
      return;
    }

    const byId = new Map(nodes.map((n) => [n.id, n]));
    const edgeSvg = edges
      .map((e, i) => {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        return `<line data-edge="${i}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#111" stroke-width="2.5" stroke-dasharray="${e.from === "user" ? "0" : "5 4"}" />`;
      })
      .join("");

    const nodeSvg = nodes
      .map((n) => {
        const sel = state.graph.selectedId === n.id;
        if (n.type === "memory") {
          const w = Math.max(120, n.label.length * 7.2 + 20);
          return `
            <g class="graph-node" data-nid="${esc(n.id)}" transform="translate(${n.x},${n.y})">
              <rect x="${-w / 2 + 3}" y="-15" width="${w}" height="34" rx="8" fill="#111"/>
              <rect x="${-w / 2}" y="-18" width="${w}" height="34" rx="8" fill="${n.fill}" stroke="#111" stroke-width="${sel ? 4 : 2.5}"/>
              <text x="0" y="3" text-anchor="middle" font-size="11.5">${esc(n.label)}</text>
            </g>`;
        }
        return `
          <g class="graph-node" data-nid="${esc(n.id)}" transform="translate(${n.x},${n.y})">
            <circle cx="3" cy="3" r="${n.r}" fill="#111"/>
            <circle cx="0" cy="0" r="${n.r}" fill="${n.fill}" stroke="#111" stroke-width="${sel ? 4 : 3}"/>
            <text x="0" y="4" text-anchor="middle" font-size="${n.type === "user" ? 11 : 10}">${esc(n.label)}</text>
          </g>`;
      })
      .join("");

    svg.innerHTML = `<g id="graphEdges">${edgeSvg}</g><g id="graphNodes">${nodeSvg}</g>`;
    attachGraphInteractions(svg);

    if (window.gsap && !reducedMotion()) {
      window.gsap.from("#graphNodes .graph-node", {
        opacity: 0,
        duration: 0.35,
        stagger: 0.03,
        ease: "power2.out",
      });
    }
  }

  function attachGraphInteractions(svg) {
    let dragging = null;
    let moved = false;

    const toSvgPoint = (evt) => {
      const pt = svg.createSVGPoint();
      pt.x = evt.clientX;
      pt.y = evt.clientY;
      return pt.matrixTransform(svg.getScreenCTM().inverse());
    };

    svg.onpointerdown = (e) => {
      const g = e.target.closest(".graph-node");
      if (!g) return;
      const node = state.graph.nodes.find((n) => n.id === g.dataset.nid);
      if (!node) return;
      dragging = { node, g };
      moved = false;
      svg.setPointerCapture(e.pointerId);
    };

    svg.onpointermove = (e) => {
      if (!dragging) return;
      moved = true;
      const p = toSvgPoint(e);
      dragging.node.x = Math.max(40, Math.min(780, p.x));
      dragging.node.y = Math.max(30, Math.min(510, p.y));
      dragging.g.setAttribute("transform", `translate(${dragging.node.x},${dragging.node.y})`);

      const byId = new Map(state.graph.nodes.map((n) => [n.id, n]));
      state.graph.edges.forEach((edge, i) => {
        if (edge.from === dragging.node.id || edge.to === dragging.node.id) {
          const line = svg.querySelector(`line[data-edge="${i}"]`);
          if (line) {
            const a = byId.get(edge.from);
            const b = byId.get(edge.to);
            line.setAttribute("x1", a.x);
            line.setAttribute("y1", a.y);
            line.setAttribute("x2", b.x);
            line.setAttribute("y2", b.y);
          }
        }
      });
    };

    svg.onpointerup = () => {
      if (dragging && !moved) {
        state.graph.selectedId = dragging.node.id;
        renderInspector(dragging.node);
        renderGraph();
      }
      dragging = null;
    };
  }

  function renderInspector(node) {
    const box = $("graphInspector");
    if (!node) {
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong>Node Inspector</strong><span class="tag tag-cat">CLICK NODE</span>
        </div>
        <div class="empty-box" style="margin:0">Click any node in the graph to inspect details.</div>`;
      return;
    }

    if (node.type === "memory" && node.memory) {
      const m = node.memory;
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong>Memory Node</strong>
          <span class="tag tag-cat">${esc(m.category || "general")}</span>
        </div>
        <div style="font-weight:700;font-size:0.98rem;padding:10px;background:var(--bg);border:2px solid var(--ink);border-radius:8px">${esc(m.fact)}</div>
        <div>
          <div class="inspector-kv"><span>Source Agent</span><strong>${esc(m.source_agent)}</strong></div>
          <div class="inspector-kv"><span>Recalled</span><strong>${node.recalled ? "YES (ACTIVE)" : "NO"}</strong></div>
          <div class="inspector-kv"><span>ID</span><strong>${esc(m.id.slice(0, 8))}</strong></div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-paper" data-nav="memories" type="button">Edit in Vault</button>
          <button class="btn btn-sm btn-red" data-mem-action="delete" data-id="${esc(m.id)}" type="button">Delete</button>
        </div>`;
      return;
    }

    if (node.type === "category") {
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong>Category Hub</strong><span class="tag tag-agent">${node.count} FACTS</span>
        </div>
        <div style="font-weight:800;font-size:1.1rem">${esc(node.label)}</div>
        <p style="margin:0;font-size:0.86rem">Groups all user memories tagged under <strong>${esc(node.label.toLowerCase())}</strong>.</p>`;
      return;
    }

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>Root User Node</strong><span class="tag tag-cat">VAULT</span>
      </div>
      <div style="font-weight:800;font-size:1.1rem">${esc(USER_ID)}</div>
      <div class="inspector-kv"><span>Total Memories</span><strong>${state.memories.length}</strong></div>`;
  }

  /* ==================== API SNIPPETS & BOOT ==================== */

  const origin = window.location.origin;
  const SNIPPETS = {
    curl: [
      {
        title: "Chat & Auto-Learn",
        sub: "POST /api/chat",
        code: `curl -X POST ${origin}/api/chat -H "content-type: application/json" -d '{"user_id":"${USER_ID}","agent":"my-agent","message":"I am vegetarian and live in Pune"}'`,
      },
      {
        title: "Recall in Any Agent",
        sub: "GET /api/memories/search",
        code: `curl "${origin}/api/memories/search?user_id=${USER_ID}&q=what+should+I+eat"`,
      },
      {
        title: "Ask the Council",
        sub: "POST /api/council",
        code: `curl -X POST ${origin}/api/council -H "content-type: application/json" -d '{"user_id":"${USER_ID}","message":"What should I cook for dinner?"}'`,
      },
    ],
    js: [
      {
        title: "Chat & Auto-Learn",
        sub: "POST /api/chat",
        code: `await fetch("${origin}/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user_id: "${USER_ID}", agent: "my-agent", message: "I live in Pune" }) }).then(r => r.json())`,
      },
      {
        title: "Recall in Any Agent",
        sub: "GET /api/memories/search",
        code: `await fetch("${origin}/api/memories/search?user_id=${USER_ID}&q=where+do+I+live").then(r => r.json())`,
      },
      {
        title: "Ask the Council",
        sub: "POST /api/council",
        code: `await fetch("${origin}/api/council", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user_id: "${USER_ID}", message: "Plan my dinner" }) }).then(r => r.json())`,
      },
    ],
    py: [
      {
        title: "Chat & Auto-Learn",
        sub: "POST /api/chat",
        code: `requests.post("${origin}/api/chat", json={"user_id": "${USER_ID}", "agent": "my-agent", "message": "I live in Pune"}).json()`,
      },
      {
        title: "Recall in Any Agent",
        sub: "GET /api/memories/search",
        code: `requests.get("${origin}/api/memories/search", params={"user_id": "${USER_ID}", "q": "where do I live"}).json()`,
      },
      {
        title: "Ask the Council",
        sub: "POST /api/council",
        code: `requests.post("${origin}/api/council", json={"user_id": "${USER_ID}", "message": "Plan my dinner"}).json()`,
      },
    ],
  };

  function renderConnectSteps(lang = "curl") {
    const steps = SNIPPETS[lang] || SNIPPETS.curl;
    $("connectSteps").innerHTML = steps
      .map(
        (s, i) => `
        <div class="step-row">
          <div class="step-info">
            <span class="step-num">${i + 1}</span>
            <div>
              <strong>${esc(s.title)}</strong>
              <small>${esc(s.sub)}</small>
            </div>
          </div>
          <div class="code-row">
            <pre>${esc(s.code)}</pre>
            <button class="btn btn-sm" data-copy-idx="${i}" data-copy-lang="${esc(lang)}" type="button">Copy</button>
          </div>
        </div>`,
      )
      .join("");
  }

  $("connectTabs").addEventListener("click", (e) => {
    const tab = e.target.closest("button[data-lang]");
    if (!tab) return;
    $("connectTabs").querySelectorAll(".connect-tab").forEach((b) => b.classList.remove("is-active"));
    tab.classList.add("is-active");
    renderConnectSteps(tab.dataset.lang);
  });

  $("connectSteps").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-copy-idx]");
    if (!btn) return;
    const item = SNIPPETS[btn.dataset.copyLang]?.[Number(btn.dataset.copyIdx)];
    if (!item) return;
    try {
      await navigator.clipboard.writeText(item.code);
      showToast(`Copied: ${item.title}`);
    } catch {
      showToast("Copy failed", true);
    }
  });

  /* ==================== PHONE QR HANDOFF & LIVE SYNC ==================== */

  const sessionUrl = `${origin}/?session=${encodeURIComponent(USER_ID)}`;
  let liveSyncTimer = null;

  function startLiveSync() {
    if (liveSyncTimer) return;
    liveSyncTimer = setInterval(() => {
      if (!document.hidden && !state.editingId) loadVault();
    }, 4000);
  }

  function openQrModal() {
    $("qrLinkInput").value = sessionUrl;
    $("qrImg").src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=${encodeURIComponent(sessionUrl)}`;
    $("qrModal").classList.add("is-open");
    popIn($("qrModal").querySelector(".modal-card"));
    startLiveSync();
  }

  function closeQrModal() {
    $("qrModal").classList.remove("is-open");
  }

  $("qrBtn").addEventListener("click", openQrModal);
  $("qrCloseBtn").addEventListener("click", closeQrModal);
  $("qrModal").addEventListener("click", (e) => {
    if (e.target === $("qrModal")) closeQrModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeQrModal();
  });
  $("qrCopyBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(sessionUrl);
      showToast("Session link copied!");
    } catch {
      showToast("Copy failed", true);
    }
  });

  if (IS_HANDOFF) {
    startLiveSync();
    showToast(`Synced to live session ${USER_ID} (auto-refreshing every 4s)`);
  }

  $("sideUserLabel").textContent = USER_ID;
  $("sideAvatar").textContent = USER_ID.slice(-2).toUpperCase();
  $("connectEndpoint").textContent = `● LIVE: ${origin}`;
  renderConnectSteps("curl");

  // Greeting by hour (neutral for any visitor)
  const hr = new Date().getHours();
  $("greetingTitle").textContent = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";

  api("GET", "/api/health")
    .then(() => { $("sideHealthTag").textContent = "LIVE"; })
    .catch(() => { $("sideHealthTag").textContent = "OFFLINE"; });

  loadVault();
})();

(() => {
  const API = "";
  const state = {
    memories: [],
    history: { agent1: [], agent2: [] },
    recalledIds: new Set(),
    freshIds: new Set(),
    recallCount: 0,
    editingId: null,
    sampleRunning: false,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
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
    toastTimer = setTimeout(() => el.classList.remove("is-open"), 3200);
  }

  async function api(method, path, body) {
    const res = await fetch(API + path, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function popIn(el) {
    if (!window.gsap || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    window.gsap.from(el, {
      scale: 0.9,
      y: 18,
      opacity: 0,
      duration: 0.35,
      ease: "back.out(1.7)",
      clearProps: "transform,opacity",
    });
  }

  /* ---------------- Vault ---------------- */

  async function loadVault() {
    try {
      const { memories = [] } = await api("GET", "/api/memories");
      state.memories = memories;
      renderVault();
    } catch (err) {
      $("vaultList").innerHTML = `<div class="chat-empty">Failed to load vault: ${escapeHtml(err.message)}</div>`;
    }
  }

  function renderVault() {
    const list = $("vaultList");
    const q = ($("vaultSearchInput").value || "").trim().toLowerCase();
    const items = q
      ? state.memories.filter(
          (m) =>
            m.fact.toLowerCase().includes(q) ||
            (m.category || "").toLowerCase().includes(q) ||
            (m.source_agent || "").toLowerCase().includes(q),
        )
      : state.memories;

    $("vaultCountTag").textContent = `${state.memories.length} FACT${state.memories.length === 1 ? "" : "S"}`;
    $("statMemories").textContent = String(state.memories.length);

    if (!items.length) {
      list.innerHTML = `<div class="chat-empty">${
        q ? "No memories match your filter." : "Vault is empty. Chat with Agent 1 or click <strong>Try Sample Flow</strong>!"
      }</div>`;
      return;
    }

    list.innerHTML = items
      .map((m) => {
        const isRecalled = state.recalledIds.has(m.id);
        const isFresh = state.freshIds.has(m.id);
        const isEditing = state.editingId === m.id;
        const cls = `mem-card${isRecalled ? " is-recalled" : ""}${isFresh ? " is-fresh" : ""}`;

        if (isEditing) {
          return `
            <div class="${cls}" data-id="${escapeHtml(m.id)}">
              <div class="mem-edit-row">
                <input class="input" id="edit-input-${escapeHtml(m.id)}" value="${escapeHtml(m.fact)}" />
              </div>
              <div class="mem-footer">
                <span class="tag tag-cat">${escapeHtml(m.category || "general")}</span>
                <div class="mem-actions">
                  <button class="btn btn-sm btn-green" data-action="save-edit" data-id="${escapeHtml(m.id)}" type="button">Save</button>
                  <button class="btn btn-sm btn-paper" data-action="cancel-edit" type="button">Cancel</button>
                </div>
              </div>
            </div>`;
        }

        return `
          <div class="${cls}" data-id="${escapeHtml(m.id)}">
            <div class="mem-fact">${escapeHtml(m.fact)}</div>
            <div class="mem-footer">
              <div class="mem-tags">
                <span class="tag tag-cat">${escapeHtml(m.category || "general")}</span>
                <span class="tag tag-agent">${escapeHtml(m.source_agent || "api")}</span>
                ${isRecalled ? `<span class="tag" style="background:var(--blue)">RECALLED</span>` : ""}
              </div>
              <div class="mem-actions">
                <button class="btn btn-sm btn-paper" data-action="edit" data-id="${escapeHtml(m.id)}" type="button">Edit</button>
                <button class="btn btn-sm btn-red" data-action="delete" data-id="${escapeHtml(m.id)}" type="button">Del</button>
              </div>
            </div>
          </div>`;
      })
      .join("");

    if (state.freshIds.size > 0) {
      list.querySelectorAll(".mem-card.is-fresh").forEach((el) => popIn(el));
    }
  }

  $("vaultList").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === "edit") {
      state.editingId = id;
      renderVault();
      const inp = $(`edit-input-${id}`);
      if (inp) {
        inp.focus();
        inp.select();
      }
      return;
    }
    if (action === "cancel-edit") {
      state.editingId = null;
      renderVault();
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
        showToast("Memory updated in D1 + Vectorize");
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
        renderVault();
        showToast("Memory deleted");
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
      }
    }
  });

  $("addMemoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("addMemoryInput");
    const fact = input.value.trim();
    if (!fact) return;
    const btn = $("addMemoryBtn");
    btn.disabled = true;
    try {
      const { memory } = await api("POST", "/api/memories", { fact, source_agent: "manual" });
      input.value = "";
      state.freshIds = new Set(memory ? [memory.id] : []);
      state.recalledIds = new Set();
      await loadVault();
      showToast("Fact saved to Memory Vault");
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $("vaultSearchInput").addEventListener("input", renderVault);
  $("refreshVaultBtn").addEventListener("click", loadVault);

  $("clearVaultBtn").addEventListener("click", async () => {
    if (!state.memories.length) return;
    const btn = $("clearVaultBtn");
    btn.disabled = true;
    try {
      await Promise.all(
        state.memories.map((m) => api("DELETE", `/api/memories/${encodeURIComponent(m.id)}`)),
      );
      state.memories = [];
      state.recalledIds.clear();
      state.freshIds.clear();
      renderVault();
      showToast("Vault cleared");
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------------- Chat (Agent 1 & Agent 2) ---------------- */

  function appendMessage(agent, role, text, meta = {}) {
    const log = $(`chat-${agent}`);
    const empty = log.querySelector(".chat-empty");
    if (empty) empty.remove();

    const div = document.createElement("div");
    div.className = `msg ${role === "user" ? "msg-user" : `msg-bot is-${agent}`}`;

    const label = role === "user" ? "You" : agent === "agent1" ? "Agent 1" : "Agent 2";
    let chipsHtml = "";
    const chips = [];
    for (const m of meta.recalled || []) {
      chips.push(`<span class="chip chip-recall" title="Recalled from ${escapeHtml(m.source_agent)}">↩ ${escapeHtml(m.fact)}</span>`);
    }
    for (const s of meta.saved || []) {
      chips.push(`<span class="chip chip-saved">+ Saved: ${escapeHtml(s.fact)}</span>`);
    }
    for (const u of meta.updated || []) {
      chips.push(`<span class="chip chip-updated">↻ Updated: ${escapeHtml(u.fact)}</span>`);
    }
    if (chips.length) {
      chipsHtml = `<div class="msg-chips">${chips.join("")}</div>`;
    }

    div.innerHTML = `
      <div class="msg-meta"><span>${escapeHtml(label)}</span>${meta.ms ? `<span>${meta.ms}ms</span>` : ""}</div>
      <div>${escapeHtml(text)}</div>
      ${chipsHtml}
    `;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    popIn(div);
    return div;
  }

  function appendTyping(agent) {
    const log = $(`chat-${agent}`);
    const empty = log.querySelector(".chat-empty");
    if (empty) empty.remove();
    const div = document.createElement("div");
    div.className = `msg msg-bot is-${agent}`;
    div.innerHTML = `<span class="typing">THINKING + SEARCHING VAULT...</span>`;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }

  async function sendChat(agent, message) {
    const input = $(`input-${agent}`);
    const btn = $(`send-${agent}`);
    const text = message.trim();
    if (!text) return null;

    appendMessage(agent, "user", text);
    const typing = appendTyping(agent);
    input.disabled = true;
    btn.disabled = true;

    const t0 = performance.now();
    try {
      const data = await api("POST", "/api/chat", {
        agent,
        message: text,
        history: state.history[agent].slice(-6),
      });
      const ms = Math.round(performance.now() - t0);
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
      if (data.recalled?.length) {
        state.recallCount += data.recalled.length;
        $("statRecalls").textContent = String(state.recallCount);
      }

      await loadVault();
      return data;
    } catch (err) {
      typing.remove();
      appendMessage(agent, "assistant", `Error: ${err.message}`);
      showToast(err.message, true);
      return null;
    } finally {
      input.disabled = false;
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
    pill.addEventListener("click", () => {
      sendChat(pill.dataset.agent, pill.dataset.msg);
    });
  });

  /* ---------------- Try Sample Flow ---------------- */

  async function runSampleFlow() {
    if (state.sampleRunning) return;
    state.sampleRunning = true;
    const btns = [$("sampleFlowBtn"), $("navSampleBtn")];
    btns.forEach((b) => {
      b.disabled = true;
      b.textContent = "⏳ Running Flow...";
    });

    try {
      $("workspace").scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("Step 1/3: Telling Agent 1 about you...");
      await sendChat("agent1", "Hi! I'm Rajat, I'm vegetarian and I live in Kolkata.");

      showToast("Step 2/3: Updating location (contradiction test)...");
      await sendChat("agent1", "Actually, I just moved to Pune last week!");

      showToast("Step 3/3: Asking Agent 2 — watch cross-agent recall!");
      await sendChat("agent2", "What should I eat for dinner tonight?");

      showToast("Sample flow complete! Agent 2 recalled Agent 1's memories.");
    } finally {
      state.sampleRunning = false;
      btns.forEach((b) => {
        b.disabled = false;
        b.textContent = "▶ Try Sample Flow";
      });
    }
  }

  $("sampleFlowBtn").addEventListener("click", runSampleFlow);
  $("navSampleBtn").addEventListener("click", runSampleFlow);

  /* ---------------- Multi-Agent Council ---------------- */

  $("councilForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("councilInput");
    const btn = $("councilBtn");
    const out = $("councilOutput");
    const message = input.value.trim();
    if (!message) return;

    btn.disabled = true;
    btn.textContent = "⚡ Deliberating...";
    out.innerHTML = `<div class="chat-empty"><span class="typing">RUNNING ARCHITECT + PRAGMATIST + CRITIC IN PARALLEL, THEN JUDGING...</span></div>`;

    const t0 = performance.now();
    try {
      const data = await api("POST", "/api/council", { message });
      const ms = Math.round(performance.now() - t0);
      const best = data.best;
      const candidates = data.candidates || [];

      const recallChips = (data.recalled || [])
        .map((m) => `<span class="chip chip-recall">↩ ${escapeHtml(m.fact)}</span>`)
        .join("");

      out.innerHTML = `
        <div class="council-winner" id="councilWinnerCard">
          <div class="council-winner-head">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="sticker sticker-pink">★ JUDGE WINNER</span>
              <strong>${escapeHtml(best.agent.toUpperCase())} — ${escapeHtml(best.role)}</strong>
            </div>
            <span class="tag">${ms}ms</span>
          </div>
          <div style="font-size:1rem;font-weight:600">${escapeHtml(best.reply)}</div>
          <div class="council-reason">JUDGE REASON: ${escapeHtml(best.reason)}</div>
          ${recallChips ? `<div class="msg-chips">${recallChips}</div>` : ""}
        </div>

        <div class="council-grid">
          ${candidates
            .map((c) => {
              const isWin = c.agent === best.agent;
              return `
                <details class="candidate-card${isWin ? " is-winner" : ""}" open>
                  <summary>
                    <span>${escapeHtml(c.agent)} (${escapeHtml(c.role)})</span>
                    <span>${isWin ? "★" : "▾"}</span>
                  </summary>
                  <p>${escapeHtml(c.reply)}</p>
                </details>`;
            })
            .join("")}
        </div>
      `;

      popIn($("councilWinnerCard"));
      state.recalledIds = new Set((data.recalled || []).map((m) => m.id));
      state.freshIds = new Set([
        ...(data.saved || []).map((m) => m.id),
        ...(data.updated || []).map((m) => m.id),
      ]);
      if (data.recalled?.length) {
        state.recallCount += data.recalled.length;
        $("statRecalls").textContent = String(state.recallCount);
      }
      await loadVault();
    } catch (err) {
      out.innerHTML = `<div class="chat-empty">Council error: ${escapeHtml(err.message)}</div>`;
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ Convene Council";
    }
  });

  /* ---------------- Connect Any Agent Curl ---------------- */

  const origin = window.location.origin;
  const chatCurl = `curl -X POST ${origin}/api/chat \\\n  -H "content-type: application/json" \\\n  -d '{"agent":"my-agent","message":"I am vegetarian and live in Pune"}'`;
  const searchCurl = `curl "${origin}/api/memories/search?q=what+should+I+eat"`;
  $("curlChat").textContent = chatCurl;
  $("curlSearch").textContent = searchCurl;

  $("copyCurlBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(`${chatCurl}\n\n${searchCurl}`);
      showToast("Copied curl commands to clipboard!");
    } catch {
      showToast("Copy failed — select the snippet manually.", true);
    }
  });

  /* ---------------- Health Check ---------------- */

  api("GET", "/api/health")
    .then(() => {
      $("healthBadge").textContent = "● CLOUDFLARE LIVE";
    })
    .catch(() => {
      $("healthBadge").textContent = "● API OFFLINE";
    });

  /* ---------------- GSAP Animations ---------------- */

  function initMotion() {
    if (!window.gsap) return;
    if (window.ScrollTrigger) window.gsap.registerPlugin(window.ScrollTrigger);

    const mm = window.gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      // 1. Hero word slam
      window.gsap.from("#heroTitle .word", {
        y: 50,
        rotate: -4,
        opacity: 0,
        duration: 0.55,
        stagger: 0.08,
        ease: "back.out(1.7)",
        clearProps: "transform,opacity",
      });

      // 2. Workspace windows pop-in
      window.gsap.from(".js-reveal", {
        scale: 0.92,
        y: 32,
        opacity: 0,
        duration: 0.5,
        stagger: 0.1,
        delay: 0.15,
        ease: "back.out(1.5)",
        clearProps: "transform,opacity",
      });

      // 3. Sticker wiggle
      window.gsap.to(".js-wiggle", {
        rotation: 2.5,
        duration: 1.4,
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut",
      });

      // 4. Infinite marquee
      const track = $("marqueeTrack");
      if (track) {
        window.gsap.to(track, {
          xPercent: -50,
          duration: 24,
          repeat: -1,
          ease: "none",
        });
      }

      // 5. Scroll progress bar + ScrollTrigger card reveals
      if (window.ScrollTrigger) {
        window.gsap.to("#progressBar", {
          scaleX: 1,
          ease: "none",
          scrollTrigger: { scrub: 0.2, start: "top top", end: "bottom bottom" },
        });

        window.gsap.utils.toArray(".js-scroll-card").forEach((card) => {
          window.gsap.from(card, {
            scale: 0.92,
            y: 44,
            opacity: 0,
            duration: 0.5,
            ease: "back.out(1.6)",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: card,
              start: "top 88%",
              once: true,
            },
          });
        });
      }
    });
  }

  /* ---------------- Boot ---------------- */

  loadVault();
  if (document.readyState === "complete") {
    initMotion();
  } else {
    window.addEventListener("load", initMotion);
  }
})();

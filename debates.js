// Voxora · debates.js — the Debates page: search, Heated / Fresh / Top tabs, topic filters,
// and pages of debates instead of endless scrolling.
// Load order in debates.html: Supabase library → config.js → app.js → feed.js → debates.js
//   debates.html?d=<id>   opens one debate (the link that "Share" copies)
//   debates.html?q=<text> starts with a search

(async () => {
  const { sb } = await window.VoxoraApp.ready;
  const { store, esc } = window.VoxoraApp;
  const F = window.VoxoraFeed;
  const $ = (id) => document.getElementById(id);
  const feedEl = $("debateFeed");
  const PER_PAGE = 4; // fits one screen on a laptop

  const params = new URLSearchParams(location.search);
  const state = {
    sort: "heated",
    page: 1,
    topic: "all",
    q: params.get("q") || "",
    unvoted: false,
    close: false,
    savedOnly: false,
    focus: params.get("d"), // a shared debate goes first
  };
  $("debateSearch").value = state.q;

  if (!sb) {
    feedEl.innerHTML = '<div class="floor-empty">Debates can\'t load yet: add your Supabase URL and key to config.js.</div>';
    return;
  }

  let all = [];
  try {
    all = await F.loadDebates({ limit: 200 });
  } catch (error) {
    console.error(error);
    feedEl.innerHTML = '<div class="floor-empty">Debates could not be loaded. Please refresh the page.</div>';
    return;
  }

  // Topic chips: only the topics that have debates
  const topics = [...new Set(all.map((d) => d.category).filter(Boolean))].sort();
  $("topicChips").innerHTML = ['all', ...topics]
    .map((t) => `<button class="chip" type="button" data-topic="${esc(t)}" aria-pressed="${t === "all"}">${esc(t === "all" ? "All" : F.categoryName(t))}</button>`)
    .join("");

  function filtered() {
    const q = state.q.trim().toLowerCase();
    let list = F.SORTS[state.sort](all);
    if (state.topic !== "all") list = list.filter((d) => d.category === state.topic);
    if (q) list = list.filter((d) => [d.title, d.description, d.categoryName, d.a, d.b, d.author].join(" ").toLowerCase().includes(q));
    if (state.unvoted) list = list.filter((d) => !d.mine);
    if (state.close) list = list.filter((d) => d.total >= 4 && Math.abs(d.votesA / d.total - 0.5) <= 0.05);
    if (state.savedOnly) list = list.filter((d) => store.get("saved", []).includes(d.id));
    if (state.focus) {
      const f = all.find((d) => d.id === state.focus);
      if (f) list = [f, ...list.filter((d) => d !== f)];
    }
    return list;
  }

  function render() {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    state.page = Math.min(state.page, pages);
    const shown = list.slice((state.page - 1) * PER_PAGE, state.page * PER_PAGE);
    $("pager").innerHTML = F.pagerHTML(state.page, pages);
    $("resultCount").textContent = `${list.length} ${list.length === 1 ? "debate" : "debates"}`;
    feedEl.innerHTML = shown.length
      ? shown.map((d) => F.cardHTML(d, { saved: store.get("saved", []).includes(d.id) })).join("")
      : all.length
        ? '<div class="floor-empty">No debates match. Try another search or topic.</div>'
        : '<div class="floor-empty">No debates yet. <a class="text-link" href="create.html">Start the first one</a>.</div>';
    // A shared link opens that debate's reasons straight away
    if (state.focus && state.page === 1) {
      const btn = feedEl.querySelector(`[data-debate="${CSS.escape(state.focus)}"] [data-act="reasons"]`);
      if (btn) btn.click();
      state.focus = null;
    }
  }

  F.bindCards(feedEl, { getDebate: (id) => all.find((d) => d.id === id), onChange: render });

  // Tabs
  document.querySelectorAll("[data-sort]").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.sort = tab.dataset.sort;
      state.page = 1;
      document.querySelectorAll("[data-sort]").forEach((t) => t.setAttribute("aria-pressed", String(t === tab)));
      render();
    });
  });

  // Pages
  $("pager").addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (!b || b.disabled) return;
    state.page += b.dataset.page === "next" ? 1 : -1;
    render();
  });

  // Topic chips
  $("topicChips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-topic]");
    if (!chip) return;
    state.topic = chip.dataset.topic;
    state.page = 1;
    $("topicChips").querySelectorAll("[data-topic]").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    render();
  });

  // "Show me" filters
  [["onlyUnvoted", "unvoted"], ["onlyClose", "close"], ["onlySaved", "savedOnly"]].forEach(([id, key]) => {
    $(id).addEventListener("change", (e) => {
      state[key] = e.target.checked;
      state.page = 1;
      render();
    });
  });

  // Search (as you type)
  let timer = null;
  $("debateSearch").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = e.target.value;
      state.page = 1;
      render();
    }, 200);
  });

  render();
})();

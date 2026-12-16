// Voxora · home.js — the Home page: Motion of the Week pinned at the top, a few heated debates,
// and the right-hand rail (your title, live 1v1s, Debater of the Week).
// Load order in index.html: Supabase library → config.js → app.js → feed.js → home.js

(async () => {
  const { sb } = await window.VoxoraApp.ready;
  const { store } = window.VoxoraApp;
  const F = window.VoxoraFeed;
  const $ = (id) => document.getElementById(id);
  const pinnedEl = $("pinnedMotion");
  const feedEl = $("homeFeed");
  const rail = $("homeRail");
  const PER_SCREEN = 3; // debates under the pinned motion, so Home fits on one screen

  // Right-hand rail fills in on its own
  Promise.all([F.meCardHTML(), F.liveCardRailHTML(), F.debaterOfWeekHTML()])
    .then((parts) => { rail.innerHTML = parts.join(""); })
    .catch(() => {});

  if (!sb) {
    pinnedEl.innerHTML = "";
    feedEl.innerHTML = '<div class="floor-empty">Debates can\'t load yet: add your Supabase URL and key to config.js.</div>';
    return;
  }

  let all = [];
  let motion = null;
  let live = null;
  let sort = "heated";

  try {
    all = await F.loadDebates({ limit: 150 });
    const { data } = await sb.rpc("current_motion");
    const motionId = (Array.isArray(data) ? data[0] : data)?.debate_id;
    motion = all.find((d) => d.id === motionId) || null;
    if (!motion && motionId) motion = (await F.loadDebates({ ids: [motionId] }))[0] || null;
    if (!motion) motion = F.SORTS.top(all)[0] || all[0] || null; // before the database script has been run
    live = (await F.liveRooms(1))[0] || null;
  } catch (error) {
    console.error(error);
    pinnedEl.innerHTML = "";
    feedEl.innerHTML = '<div class="floor-empty">Debates could not be loaded. Please refresh the page.</div>';
    return;
  }

  const savedNow = (id) => store.get("saved", []).includes(id);

  function render() {
    pinnedEl.innerHTML = motion ? F.cardHTML(motion, { pinned: true, saved: savedNow(motion.id) }) : "";
    const rest = F.SORTS[sort](all.filter((d) => d.id !== motion?.id));
    const picks = rest.slice(0, live ? PER_SCREEN - 1 : PER_SCREEN);
    if (!picks.length && !live) {
      feedEl.innerHTML = all.length
        ? '<div class="floor-empty">Nothing here yet. Try another tab.</div>'
        : '<div class="floor-empty">No debates yet. <a class="text-link" href="create.html">Start the first one</a>.</div>';
      return;
    }
    const cards = picks.map((d) => F.cardHTML(d, { saved: savedNow(d.id) }));
    if (live) cards.splice(1, 0, F.liveCardHTML(live)); // a live 1v1 shows second, like a featured post
    feedEl.innerHTML = cards.join("");
  }

  F.bindCards($("homeMain"), {
    getDebate: (id) => (motion?.id === id ? motion : all.find((d) => d.id === id)),
    onChange: render,
  });

  document.querySelectorAll("[data-sort]").forEach((tab) => {
    tab.addEventListener("click", () => {
      sort = tab.dataset.sort;
      document.querySelectorAll("[data-sort]").forEach((t) => t.setAttribute("aria-pressed", String(t === tab)));
      render();
    });
  });

  render();
})();

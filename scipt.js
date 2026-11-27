// Voxora · debates-live.js
// Makes the debate buttons work for real, using your Supabase database.
// Used on: index.html, debates.html, trending.html, saved.html, create.html
//
// Votes     → saved in the "debate_votes" table (one vote per member, can be changed)
// Discuss   → opens a real comment box, saved in the "comments" table
// Save      → remembered in this browser (your personal reading list)
// Publish   → create.html saves new debates in the "debates" table

(async () => {
  const cfg = window.VOXORA_CONFIG || {};
  const page = document.body.dataset.page || "home";

  // ---------- SMALL HELPERS ----------
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem("voxora_" + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("voxora_" + k, JSON.stringify(v)); } catch {} },
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const $ = (id) => document.getElementById(id);

  // Categories: saved in lowercase in the database, shown with nice names
  const CATEGORY_NAMES = {
    technology: "Technology", society: "Society", philosophy: "Philosophy", politics: "Politics",
    science: "Science", culture: "Culture", economics: "Economics", environment: "Environment",
    education: "Education", niche: "Niche & Unusual",
  };
  const categoryName = (c) => CATEGORY_NAMES[String(c || "").toLowerCase()] || c || "General";
  const categoryKey = (name) =>
    Object.keys(CATEGORY_NAMES).find((k) => CATEGORY_NAMES[k] === name) || String(name || "").toLowerCase();

  // ---------- CONNECT TO SUPABASE ----------
  let sb = null;
  let user = null;
  const configured =
    window.supabase?.createClient &&
    cfg.supabaseUrl?.startsWith("https://") &&
    cfg.supabaseAnonKey &&
    !cfg.supabaseAnonKey.includes("YOUR_");
  if (configured) sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  // ---------- PAGE SHELL (profile, theme, notifications, footer) ----------
  function avatarMarkup(profile) {
    return profile?.photo
      ? `<img class="avatar" src="${esc(profile.photo)}" alt="Profile photo">`
      : `<div class="avatar">${esc((profile?.name || "V").slice(0, 1).toUpperCase())}</div>`;
  }

  function hydrateShell() {
    const profile = store.get("profile", { name: "Guest", bio: "", photo: "" });
    const mini = document.querySelector(".profile-mini");
    if (mini) mini.innerHTML = `${avatarMarkup(profile)}<span class="mini-text"><b>${esc(profile.name || "Your profile")}</b><small>${user ? "Signed in" : "Sign in on your profile"}</small></span>`;
    const top = $("topProfile");
    if (top) top.innerHTML = avatarMarkup(profile);
    const yr = $("footerYear");
    if (yr) yr.textContent = new Date().getFullYear();
    const cl = $("contactLink");
    if (cl) cl.href = `mailto:${encodeURIComponent(cfg.contactEmail || "voxorake@gmail.com")}`;
    const ig = document.querySelector(".footer a[target]");
    if (ig) ig.href = cfg.instagramUrl || "https://www.instagram.com/voxorake/";
    const notify = $("notifyBtn");
    if (notify) notify.onclick = () => showMessage("You're all caught up. New replies will appear here once notifications are connected.");
    const theme = $("themeToggle");
    if (theme) theme.onclick = () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      store.set("theme", next);
    };
    document.documentElement.dataset.theme = store.get("theme", "dark");
  }

  // A message bar at the top of the page (instead of pop-up alerts)
  function showMessage(text, isError = false) {
    let bar = $("liveMessage");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "liveMessage";
      bar.className = "notice live-message";
      bar.setAttribute("role", "status");
      bar.setAttribute("aria-live", "polite");
      $("pageContent")?.prepend(bar);
    }
    bar.innerHTML = text;
    bar.classList.toggle("is-error", isError);
    bar.hidden = false;
    clearTimeout(showMessage.timer);
    showMessage.timer = setTimeout(() => { bar.hidden = true; }, 6000);
  }

  const signInLink = 'Please <a href="profile.html">sign in on your profile page</a> first.';

  // ---------- LOAD DEBATES ----------
  let allDebates = [];
  let myVotes = {}; // debate id → "a" or "b"

  async function loadDebates() {
    if (!sb) return [];

    const { data: rows, error } = await sb
      .from("debates")
      .select("id, title, description, category, side_a, side_b, created_at, author_id")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    if (!rows.length) return [];

    const ids = rows.map((d) => d.id);

    // Vote totals (one request per debate, run at the same time)
    const voteResults = await Promise.all(
      rows.map((d) =>
        sb.rpc("get_debate_vote_counts", { p_debate_id: d.id }).then(({ data, error }) => {
          if (error) return { a: 0, b: 0 };
          const r = Array.isArray(data) ? data[0] : data;
          return { a: Number(r?.side_a_count || 0), b: Number(r?.side_b_count || 0) };
        }),
      ),
    );

    // Comment counts
    const { data: commentRows } = await sb.from("comments").select("debate_id").in("debate_id", ids);
    const commentCounts = {};
    (commentRows || []).forEach((c) => { commentCounts[c.debate_id] = (commentCounts[c.debate_id] || 0) + 1; });

    // Which side I voted for
    myVotes = {};
    if (user) {
      const { data: mine } = await sb.from("debate_votes").select("debate_id, vote").eq("user_id", user.id).in("debate_id", ids);
      (mine || []).forEach((v) => { myVotes[v.debate_id] = v.vote === "side_a" ? "a" : "b"; });
    }

    return rows.map((d, i) => ({
      id: d.id,
      title: d.title,
      description: d.description,
      category: categoryName(d.category),
      a: d.side_a || "For",
      b: d.side_b || "Against",
      votesA: voteResults[i].a,
      votesB: voteResults[i].b,
      comments: commentCounts[d.id] || 0,
      created: new Date(d.created_at).getTime(),
    }));
  }

  // ---------- DRAW A DEBATE CARD (same look as before) ----------
  function score(d) {
    const age = Math.max(0, (Date.now() - d.created) / 3600000);
    return (d.votesA + d.votesB + d.comments * 2) * (1 + Math.exp(-age / 72));
  }

  function card(d) {
    const total = d.votesA + d.votesB;
    const pct = total ? Math.round((d.votesA / total) * 100) : 50;
    const saved = store.get("saved", []).includes(d.id);
    const mine = myVotes[d.id];
    return `<article class="card debate-card" data-debate="${esc(d.id)}">
      <div class="debate-meta"><span class="tag purple">${esc(d.category)}</span><span>${total} votes</span><span>${d.comments} comments</span></div>
      <h3>${esc(d.title)}</h3>
      <p>${esc(d.description || "Make your case and hear the other side.")}</p>
      <div class="bar"><span style="width:${pct}%"></span><span style="width:${100 - pct}%"></span></div>
      <div class="debate-meta"><span>${esc(d.a)} · ${d.votesA}</span><span>${esc(d.b)} · ${d.votesB}</span></div>
      <div class="vote-row">
        <button class="vote ${mine === "a" ? "chosen" : ""}" data-vote="a" aria-pressed="${mine === "a"}">${esc(d.a)}</button>
        <button class="vote ${mine === "b" ? "chosen" : ""}" data-vote="b" aria-pressed="${mine === "b"}">${esc(d.b)}</button>
      </div>
      <div class="actions" style="justify-content:space-between">
        <span class="muted" style="font-size:11px">${new Date(d.created).toLocaleDateString()}</span>
        <button class="btn ghost small" data-comment aria-expanded="false">Discuss (${d.comments})</button>
        <button class="btn ghost small" data-save aria-pressed="${saved}">${saved ? "♥ Saved" : "♡ Save"}</button>
      </div>
      <div class="comments-box hidden">
        <div class="comment-list"></div>
        <div class="field"><label for="c-${esc(d.id)}">Your comment</label><textarea id="c-${esc(d.id)}" maxlength="1000" placeholder="Add a thoughtful comment..."></textarea></div>
        <button class="btn primary small" data-post>Post comment</button>
      </div>
    </article>`;
  }

  // ---------- SHOW THE RIGHT LIST FOR THIS PAGE ----------
  function render() {
    const targetId = { trending: "trendingList", saved: "savedList", home: "homeDebates" }[page] || "debateList";
    const el = $(targetId);
    if (!el) return;

    if (!sb) {
      el.innerHTML = '<div class="empty">Debates can\'t load yet: add your Supabase URL and key to config.js.</div>';
      return;
    }

    let ds = [...allDebates];
    const q = ($("debateSearch")?.value || "").toLowerCase();
    const cat = window.activeCat || "All";
    if (page === "saved") ds = ds.filter((d) => store.get("saved", []).includes(d.id));
    if (page === "trending") ds.sort((a, b) => score(b) - score(a));
    if (page === "home") ds = ds.slice(0, 2);
    if (q) ds = ds.filter((d) => (d.title + " " + (d.description || "") + " " + d.category).toLowerCase().includes(q));
    if (cat !== "All") ds = ds.filter((d) => d.category === cat);

    el.innerHTML = ds.length
      ? ds.map(card).join("")
      : `<div class="empty">${page === "saved" ? "Nothing saved yet. Tap ♡ Save on any debate." : 'No debates yet. <a href="create.html" style="color:var(--accent)">Start the first one</a>.'}</div>`;
  }

  function setupFilters() {
    const filters = $("categoryFilters");
    if (!filters) return;
    const cats = ["All", ...new Set(allDebates.map((d) => d.category))];
    filters.innerHTML = cats
      .map((c) => `<button class="topic-chip ${c === (window.activeCat || "All") ? "selected" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`)
      .join("");
    filters.querySelectorAll("[data-cat]").forEach((b) => {
      b.onclick = () => {
        window.activeCat = b.dataset.cat;
        filters.querySelectorAll("button").forEach((x) => x.classList.toggle("selected", x === b));
        render();
      };
    });
  }

  // ---------- COMMENTS ----------
  async function loadComments(cardEl) {
    const list = cardEl.querySelector(".comment-list");
    list.innerHTML = '<p class="muted">Loading comments...</p>';
    const { data, error } = await sb
      .from("comments")
      .select("id, content, created_at, author_id")
      .eq("debate_id", cardEl.dataset.debate)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) {
      list.innerHTML = '<p class="muted">Comments could not be loaded.</p>';
      return;
    }
    const authorIds = [...new Set(data.map((c) => c.author_id).filter(Boolean))];
    const names = {};
    if (authorIds.length) {
      const { data: profiles } = await sb.from("profiles").select("id, username, full_name").in("id", authorIds);
      (profiles || []).forEach((p) => { names[p.id] = p.username || p.full_name; });
    }
    list.innerHTML = data.length
      ? data.map((c) => `<div class="comment"><b>${esc(names[c.author_id] || "Debater")}</b><small>${new Date(c.created_at).toLocaleString()}</small><p>${esc(c.content)}</p></div>`).join("")
      : '<p class="muted">No comments yet. Start the discussion.</p>';
  }

  // ---------- ONE CLICK HANDLER FOR EVERY BUTTON ON EVERY CARD ----------
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-vote], [data-comment], [data-save], [data-post]");
    const cardEl = button?.closest("[data-debate]");
    if (!button || !cardEl) return;
    const id = cardEl.dataset.debate;
    const debate = allDebates.find((d) => String(d.id) === id);

    // SAVE (this browser only)
    if (button.hasAttribute("data-save")) {
      let saved = store.get("saved", []);
      saved = saved.includes(id) ? saved.filter((x) => x !== id) : [...saved, id];
      store.set("saved", saved);
      render();
      return;
    }

    // DISCUSS: show or hide the comment box
    if (button.hasAttribute("data-comment")) {
      const box = cardEl.querySelector(".comments-box");
      const opening = box.classList.contains("hidden");
      box.classList.toggle("hidden", !opening);
      button.setAttribute("aria-expanded", String(opening));
      if (opening) await loadComments(cardEl);
      return;
    }

    if (!user) {
      showMessage(signInLink, true);
      return;
    }

    // VOTE (one vote per member; voting again changes your side)
    if (button.hasAttribute("data-vote")) {
      const side = button.dataset.vote;
      cardEl.querySelectorAll("[data-vote]").forEach((b) => (b.disabled = true));
      const { error } = await sb.from("debate_votes").upsert(
        { debate_id: id, user_id: user.id, vote: side === "a" ? "side_a" : "side_b" },
        { onConflict: "debate_id,user_id" },
      );
      if (error) {
        console.error("Vote error:", error);
        showMessage("Your vote could not be saved. Please try again.", true);
        cardEl.querySelectorAll("[data-vote]").forEach((b) => (b.disabled = false));
        return;
      }
      // Update this debate's totals without reloading the page
      const previous = myVotes[id];
      if (debate && previous !== side) {
        if (previous === "a") debate.votesA--;
        if (previous === "b") debate.votesB--;
        if (side === "a") debate.votesA++; else debate.votesB++;
      }
      myVotes[id] = side;
      render();
      showMessage(`Vote saved: ${esc(side === "a" ? debate?.a : debate?.b)}.`);
      return;
    }

    // POST A COMMENT
    if (button.hasAttribute("data-post")) {
      const input = cardEl.querySelector("textarea");
      const content = input.value.trim();
      if (!content) {
        input.focus();
        return;
      }
      button.disabled = true;
      button.textContent = "Posting...";
      const { error } = await sb.from("comments").insert({ debate_id: id, author_id: user.id, content });
      button.disabled = false;
      button.textContent = "Post comment";
      if (error) {
        console.error("Comment error:", error);
        showMessage("Your comment could not be posted. Please try again.", true);
        return;
      }
      input.value = "";
      if (debate) debate.comments++;
      cardEl.querySelector("[data-comment]").textContent = `Discuss (${debate ? debate.comments : ""})`;
      await loadComments(cardEl);
    }
  });

  // ---------- CREATE PAGE ----------
  function setupCreate() {
    const form = $("createDebateForm");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!sb) {
        showMessage("Add your Supabase URL and key to config.js first.", true);
        return;
      }
      if (!user) {
        showMessage(signInLink, true);
        return;
      }
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      submit.textContent = "Publishing...";
      const { error } = await sb.from("debates").insert({
        author_id: user.id,
        title: $("debateTitle").value.trim(),
        description: $("debateDescription").value.trim(),
        category: categoryKey($("debateCategory").value),
        side_a: $("sideA").value.trim() || "Agree",
        side_b: $("sideB").value.trim() || "Disagree",
      });
      submit.disabled = false;
      submit.textContent = "Publish debate ↗";
      if (error) {
        console.error("Publish error:", error);
        showMessage("Your debate could not be published: " + esc(error.message), true);
        return;
      }
      location.href = "debates.html";
    });
  }

  // ---------- START ----------
  if (sb) {
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
  }
  hydrateShell();

  if (page === "create") {
    setupCreate();
    return;
  }

  const listEl = $({ trending: "trendingList", saved: "savedList", home: "homeDebates" }[page] || "debateList");
  if (listEl && sb) listEl.innerHTML = '<div class="empty">Loading debates...</div>';

  try {
    allDebates = await loadDebates();
  } catch (error) {
    console.error("Could not load debates:", error);
    if (listEl) listEl.innerHTML = '<div class="empty">Debates could not be loaded. Check config.js and your Supabase tables.</div>';
    return;
  }

  setupFilters();
  $("debateSearch")?.addEventListener("input", render);
  render();
  if (page === "trending") setInterval(render, 30000);
})();
// Voxora · debates-live.js
// Fills in the debate pages from your Supabase database.
// Used on: index.html, debates.html, trending.html, saved.html, create.html
// The layout of a debate card is written in each page's HTML (<template id="debateCardTpl">);
// this file only copies that card and fills in the words and numbers.
//
// Votes     → saved in the "debate_votes" table (one vote per member, can be changed)
// Discuss   → comments, saved in the "comments" table
// Save      → remembered in this browser (your personal reading list)
// Publish   → create.html saves new debates in the "debates" table

(async () => {
  const page = document.body.dataset.page || "home";
  const { sb, user } = await window.VoxoraApp.ready;
  const { store, esc, toast, signInUrl, fromTemplate, fill, showOnly } = window.VoxoraApp;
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

  const signInMessage = () => `<a href="${signInUrl()}">Sign in or create an account</a> to do that.`;
  const STATES = ["debatesLoading", "debatesEmpty", "debatesNoMatch", "debatesError", "debatesOffline"];

  // ---------- CREATE PAGE ----------
  if (page === "create") {
    const form = $("createDebateForm");
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!sb) return toast("Add your Supabase URL and key to config.js first.", true);
      if (!user) return toast(signInMessage(), true);
      const submit = form.querySelector('[type="submit"]');
      const label = submit.textContent;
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
      submit.textContent = label;
      if (error) {
        console.error("Publish error:", error);
        toast("Your debate could not be published: " + esc(error.message), true);
        return;
      }
      location.href = "debates.html";
    });
    return;
  }

  // ---------- LIST PAGES ----------
  const listEl = $({ trending: "trendingList", saved: "savedList", home: "homeDebates" }[page] || "debateList");
  if (!listEl) return;

  if (!sb) {
    showOnly(STATES, "debatesOffline");
    return;
  }

  let allDebates = [];
  let myVotes = {}; // debate id → "a" or "b"
  let activeCat = "All";

  async function loadDebates() {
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
      id: String(d.id),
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

  // Trending: votes + comments (worth double) with a boost for new debates
  function score(d) {
    const age = Math.max(0, (Date.now() - d.created) / 3600000);
    return (d.votesA + d.votesB + d.comments * 2) * (1 + Math.exp(-age / 72));
  }

  // Copy the card from the page's template and fill it in
  function makeCard(d) {
    const card = fromTemplate("debateCardTpl");
    const total = d.votesA + d.votesB;
    const pct = total ? Math.round((d.votesA / total) * 100) : 50;
    const saved = store.get("saved", []).includes(d.id);
    const mine = myVotes[d.id];

    card.dataset.debate = d.id;
    fill(card, {
      category: d.category,
      total,
      comments: d.comments,
      title: d.title,
      description: d.description || "Make your case and hear the other side.",
      sideA: d.a,
      sideB: d.b,
      votesA: d.votesA,
      votesB: d.votesB,
      date: new Date(d.created).toLocaleDateString(),
    });
    card.querySelector(".bar-a").style.width = pct + "%";
    card.querySelector(".bar-b").style.width = 100 - pct + "%";
    card.querySelectorAll("[data-vote]").forEach((b) => {
      const chosen = b.dataset.vote === mine;
      b.classList.toggle("chosen", chosen);
      b.setAttribute("aria-pressed", String(chosen));
    });
    const save = card.querySelector("[data-save]");
    save.textContent = saved ? "♥ Saved" : "♡ Save";
    save.setAttribute("aria-pressed", String(saved));
    const textarea = card.querySelector("textarea");
    textarea.id = "c-" + d.id;
    card.querySelector(".comments-box label").htmlFor = textarea.id;
    return card;
  }

  function render() {
    let ds = [...allDebates];
    const q = ($("debateSearch")?.value || "").toLowerCase();
    if (page === "saved") ds = ds.filter((d) => store.get("saved", []).includes(d.id));
    if (page === "trending") ds.sort((a, b) => score(b) - score(a));
    if (page === "home") ds = ds.slice(0, 4);
    const before = ds.length;
    if (q) ds = ds.filter((d) => (d.title + " " + (d.description || "") + " " + d.category).toLowerCase().includes(q));
    if (activeCat !== "All") ds = ds.filter((d) => d.category === activeCat);

    listEl.replaceChildren(...ds.map(makeCard));
    showOnly(STATES, ds.length ? null : before ? "debatesNoMatch" : "debatesEmpty");
  }

  function setupFilters() {
    const filters = $("categoryFilters");
    if (!filters || !$("chipTpl")) return;
    const cats = ["All", ...new Set(allDebates.map((d) => d.category))];
    filters.replaceChildren(...cats.map((c) => {
      const chip = fromTemplate("chipTpl");
      chip.textContent = c;
      chip.classList.toggle("selected", c === activeCat);
      chip.onclick = () => {
        activeCat = c;
        filters.querySelectorAll(".topic-chip").forEach((x) => x.classList.toggle("selected", x === chip));
        render();
      };
      return chip;
    }));
  }

  // ---------- COMMENTS ----------
  async function loadComments(cardEl) {
    const list = cardEl.querySelector(".comment-list");
    const status = cardEl.querySelector(".comments-status");
    status.textContent = "Loading comments...";
    const { data, error } = await sb
      .from("comments")
      .select("id, content, created_at, author_id")
      .eq("debate_id", cardEl.dataset.debate)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) {
      status.textContent = "Comments could not be loaded.";
      return;
    }
    const authorIds = [...new Set(data.map((c) => c.author_id).filter(Boolean))];
    const names = {};
    if (authorIds.length) {
      const { data: profiles } = await sb.from("profiles").select("id, username, full_name").in("id", authorIds);
      const name = (v) => { const t = String(v ?? "").trim(); return ["", "null", "nullable", "undefined"].includes(t.toLowerCase()) ? "" : t; };
      (profiles || []).forEach((p) => { names[p.id] = name(p.full_name) || name(p.username); });
    }
    list.replaceChildren(...data.map((c) => fill(fromTemplate("commentTpl"), {
      name: names[c.author_id] || "Debater",
      when: new Date(c.created_at).toLocaleString(),
      text: c.content,
    })));
    status.textContent = data.length ? "" : "No comments yet. Start the discussion.";
  }

  // ---------- ONE CLICK HANDLER FOR EVERY BUTTON ON EVERY CARD ----------
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-vote], [data-comment], [data-save], [data-post]");
    const cardEl = button?.closest("[data-debate]");
    if (!button || !cardEl) return;
    const id = cardEl.dataset.debate;
    const debate = allDebates.find((d) => d.id === id);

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
      toast(signInMessage(), true);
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
        toast("Your vote could not be saved. Please try again.", true);
        cardEl.querySelectorAll("[data-vote]").forEach((b) => (b.disabled = false));
        return;
      }
      const previous = myVotes[id];
      if (debate && previous !== side) {
        if (previous === "a") debate.votesA--;
        if (previous === "b") debate.votesB--;
        if (side === "a") debate.votesA++; else debate.votesB++;
      }
      myVotes[id] = side;
      render();
      toast(`Vote saved: ${esc(side === "a" ? debate?.a : debate?.b)}.`);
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
        toast("Your comment could not be posted. Please try again.", true);
        return;
      }
      input.value = "";
      if (debate) debate.comments++;
      cardEl.querySelectorAll('[data-f="comments"]').forEach((el) => (el.textContent = debate ? debate.comments : ""));
      await loadComments(cardEl);
    }
  });

  // ---------- START ----------
  try {
    allDebates = await loadDebates();
  } catch (error) {
    console.error("Could not load debates:", error);
    showOnly(STATES, "debatesError");
    return;
  }

  setupFilters();
  $("debateSearch")?.addEventListener("input", render);
  render();
  if (page === "trending") setInterval(render, 30000);
})();

// Voxora · feed.js — the debate cards used on Home and Debates, plus titles, records and the right-hand rail.
// Needs app.js first (it provides window.VoxoraApp), and supabase-floor-features.sql in your database.
// Other scripts use it as  window.VoxoraFeed.

(() => {
  const app = () => window.VoxoraApp;
  const esc = (s) => app().esc(s);

  // ---------- ICONS ----------
  const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICON = {
    up: svg('<path d="m6 15 6-6 6 6"/>'),
    down: svg('<path d="m6 9 6 6 6-6"/>'),
    chat: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    swap: svg('<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>'),
    sword: svg('<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>'),
    spark: svg('<path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7z"/>'),
    share: svg('<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>'),
    save: svg('<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>'),
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    prev: svg('<path d="m15 18-6-6 6-6"/>'),
    next: svg('<path d="m9 18 6-6-6-6"/>'),
  };

  // ---------- CATEGORIES (same names as the rest of the site) ----------
  const CATEGORY_NAMES = {
    technology: "Technology", society: "Society", philosophy: "Philosophy", politics: "Politics", science: "Science",
    culture: "Culture", economics: "Economics", environment: "Environment", education: "Education", niche: "Niche & Unusual",
  };
  const categoryName = (c) => CATEGORY_NAMES[String(c || "").toLowerCase()] || c || "General";

  // ---------- DEBATER TITLES ----------
  // Earned by winning 1v1 debates. Change the numbers here to make them easier or harder.
  const TITLES = [
    { name: "Grandmaster", wins: 50, streak: 10, cls: "t-grand", color: "#ffcf5c", rule: "50 wins + a 10-win streak" },
    { name: "Advocate", wins: 25, cls: "t-adv", color: "#6ee7b7", rule: "25 wins" },
    { name: "Orator", wins: 10, cls: "t-orator", color: "#c4b5fd", rule: "10 wins" },
    { name: "Speaker", wins: 3, cls: "t-speaker", color: "#7ab0ff", rule: "3 wins" },
    { name: "Rookie", wins: 0, cls: "t-rookie", color: "#c9cee0", rule: "Where everyone starts" },
  ];
  const EMPTY_RECORD = { wins: 0, losses: 0, draws: 0, current_streak: 0, best_streak: 0, minds_changed: 0 };

  function titleFor(rec) {
    const wins = rec?.wins || 0;
    const best = rec?.best_streak || 0;
    return TITLES.find((t) => wins >= t.wins && (!t.streak || best >= t.streak));
  }

  // Next title, how many wins are needed, and how far along you are (0–1)
  function nextTitle(rec) {
    const cur = titleFor(rec);
    const i = TITLES.indexOf(cur);
    if (i === 0) return null;
    const next = TITLES[i - 1];
    const wins = rec?.wins || 0;
    const need = Math.max(0, next.wins - wins);
    const span = next.wins - cur.wins || 1;
    return { title: next, need, progress: Math.max(0, Math.min(1, (wins - cur.wins) / span)), needsStreak: need === 0 && !!next.streak };
  }

  const titleBadge = (rec) => {
    const t = titleFor(rec);
    return `<span class="ttl ${t.cls}" title="Debater title">${t.name}</span>`;
  };

  // Win records (and minds changed) for a list of members → { userId: record }
  async function records(userIds) {
    const { sb } = await app().ready;
    const ids = [...new Set((userIds || []).filter(Boolean))];
    const out = {};
    ids.forEach((id) => { out[id] = { ...EMPTY_RECORD }; });
    if (!sb || !ids.length) return out;
    const { data, error } = await sb.rpc("debater_records", { p_users: ids });
    if (!error) (data || []).forEach((r) => { out[r.user_id] = r; });
    return out;
  }

  // ---------- SMALL HELPERS ----------
  function timeAgo(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    if (s < 86400 * 30) return Math.floor(s / 86400) + "d";
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  const pct = (a, total) => (total ? Math.round((a / total) * 100) : 50);
  const shareLink = (id) => new URL("debates.html?d=" + encodeURIComponent(id), location.href).href;
  const signInLink = () => `Please <a class="text-link" href="${app().signInUrl()}">sign in or create an account</a> first.`;

  // ---------- LOADING DEBATES ----------
  const DEBATE_FIELDS = "id, title, description, category, side_a, side_b, created_at, author_id";

  async function loadDebates({ limit = 150, ids = null } = {}) {
    const { sb } = await app().ready;
    if (!sb) throw new Error("offline");
    let q = sb.from("debates").select(DEBATE_FIELDS);
    if (ids) q = q.in("id", ids);
    else q = q.order("created_at", { ascending: false }).limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return enrich(data || []);
  }

  // Add vote counts, reasons, top reasons, your vote, authors and their titles
  async function enrich(rows) {
    if (!rows.length) return [];
    const { sb, user } = await app().ready;
    const ids = rows.map((d) => String(d.id));

    const [stats, tops, mine, authors] = await Promise.all([
      sb.rpc("feed_stats", { p_ids: ids }),
      sb.rpc("top_reasons", { p_ids: ids }),
      user ? sb.from("debate_votes").select("debate_id, vote").eq("user_id", user.id).in("debate_id", rows.map((d) => d.id)) : { data: [] },
      sb.from("profiles").select("id, username, full_name").in("id", [...new Set(rows.map((d) => d.author_id).filter(Boolean))]),
    ]);

    const statsById = {};
    if (!stats.error) (stats.data || []).forEach((s) => { statsById[s.debate_id] = s; });
    else await fallbackStats(sb, rows, statsById); // before supabase-floor-features.sql has been run

    const topById = {};
    if (!tops.error) (tops.data || []).forEach((t) => {
      (topById[t.debate_id] ||= {})[t.side === "side_a" ? "a" : "b"] = t;
    });

    const myVote = {};
    (mine.data || []).forEach((v) => { myVote[String(v.debate_id)] = v.vote === "side_a" ? "a" : "b"; });

    const people = {};
    (authors.data || []).forEach((p) => { people[p.id] = p; });
    const recs = await records(rows.map((d) => d.author_id));

    return rows.map((d) => {
      const id = String(d.id);
      const s = statsById[id] || {};
      const votesA = Number(s.votes_a || 0);
      const votesB = Number(s.votes_b || 0);
      return {
        id,
        title: d.title,
        description: d.description || "",
        category: String(d.category || "").toLowerCase(),
        categoryName: categoryName(d.category),
        a: d.side_a || "Agree",
        b: d.side_b || "Disagree",
        votesA,
        votesB,
        total: votesA + votesB,
        reasons: Number(s.reasons || 0),
        changed: Number(s.changed_week || 0),
        created: d.created_at,
        authorId: d.author_id,
        author: people[d.author_id]?.username || people[d.author_id]?.full_name || "member",
        authorRec: recs[d.author_id] || EMPTY_RECORD,
        top: topById[id] || {},
        mine: myVote[id] || null,
      };
    });
  }

  async function fallbackStats(sb, rows, out) {
    await Promise.all(rows.map((d) =>
      sb.rpc("get_debate_vote_counts", { p_debate_id: d.id }).then(({ data }) => {
        const r = Array.isArray(data) ? data[0] : data;
        out[String(d.id)] = { votes_a: r?.side_a_count || 0, votes_b: r?.side_b_count || 0, reasons: 0, changed_week: 0 };
      }),
    ));
  }

  // ---------- SORTING ----------
  const hoursSince = (iso) => Math.max(0, (Date.now() - new Date(iso).getTime()) / 3.6e6);
  const SORTS = {
    // Lots of votes, reasons and side-switching, recently
    heated: (list) => [...list].sort((x, y) => heat(y) - heat(x)),
    fresh: (list) => [...list].sort((x, y) => new Date(y.created) - new Date(x.created)),
    top: (list) => list.filter((d) => hoursSince(d.created) <= 24 * 7).sort((x, y) => y.total - x.total || y.reasons - x.reasons),
  };
  function heat(d) {
    return (d.total + 2 * d.reasons + 3 * d.changed + 1) / Math.pow(hoursSince(d.created) + 6, 0.8);
  }

  // ---------- CARDS ----------
  function reasonLine(d, side) {
    const r = d.top[side];
    if (!r) return "";
    const label = side === "a" ? `Top ${esc(d.a)}:` : `Top ${esc(d.b)}:`;
    return `<div class="reason-line"><b class="${side === "a" ? "for" : "against"}">${label}</b> “${esc(r.content)}”</div>`;
  }

  function cardHTML(d, { pinned = false, saved = false } = {}) {
    const pa = pct(d.votesA, d.total);
    const meta = pinned
      ? `<span class="pin-label">PINNED · MOTION OF THE WEEK</span><span>· ends Sunday</span>`
      : `<a class="who" href="member.html?id=${encodeURIComponent(d.authorId || "")}">@${esc(d.author)}</a>${titleBadge(d.authorRec)}<span>· ${timeAgo(d.created)}</span>`;
    const split = d.total
      ? `<span class="sa">${esc(d.a)} ${pa}%</span><span class="sbar"><span style="width:${pa}%"></span></span><span class="sb">${100 - pa}% ${esc(d.b)}</span>`
      : `<span class="sa">${esc(d.a)}</span><span class="sbar empty"></span><span class="sb">${esc(d.b)}</span>`;
    return `
      <article class="post${pinned ? " pinned" : ""}" data-debate="${esc(d.id)}">
        <div class="vcol">
          <button class="vbtn for" type="button" data-vote="a" aria-pressed="${d.mine === "a"}" aria-label="Vote ${esc(d.a)}" title="${esc(d.a)}">${ICON.up}</button>
          <b title="Votes">${d.total}</b>
          <button class="vbtn against" type="button" data-vote="b" aria-pressed="${d.mine === "b"}" aria-label="Vote ${esc(d.b)}" title="${esc(d.b)}">${ICON.down}</button>
        </div>
        <div class="pbody">
          <div class="pmeta">${meta}<span class="topic">${esc(d.categoryName)}</span></div>
          <h3 class="ptitle">${esc(d.title)}</h3>
          ${pinned && d.description ? `<p class="pdesc">${esc(d.description)}</p>` : ""}
          <div class="split">${split}</div>
          ${reasonLine(d, "a")}${reasonLine(d, "b")}
          <div class="pacts">
            <button class="act" type="button" data-act="reasons" aria-expanded="false">${ICON.chat}${d.reasons} ${d.reasons === 1 ? "reason" : "reasons"}</button>
            <button class="act" type="button" data-act="mind" aria-expanded="false">${ICON.swap}Change my mind</button>
            <a class="act" href="arena.html?topic=${encodeURIComponent(d.title)}" title="Open a 1v1 room on this motion">${ICON.sword}1v1</a>
            <a class="act ai" href="ai-lab.html?motion=${encodeURIComponent(d.title)}" title="Practise against an AI opponent">${ICON.spark}Spar AI</a>
            <button class="act" type="button" data-act="share" aria-label="Share" title="Share">${ICON.share}</button>
            <button class="act" type="button" data-act="save" aria-pressed="${saved}" aria-label="${saved ? "Saved" : "Save"}" title="${saved ? "Saved" : "Save"}">${ICON.save}</button>
            ${d.changed ? `<span class="changed">${ICON.swap}${d.changed} changed sides</span>` : pinned ? `<span class="changed" style="color:var(--muted);font-weight:500">Best reason wins <b style="color:var(--warn);margin-left:4px">Debater of the Week</b></span>` : ""}
          </div>
          <div class="ppanel" hidden></div>
        </div>
      </article>`;
  }

  function liveCardHTML(room) {
    const members = room.room_members || [];
    const seat = (side) => members.find((m) => m.side === side);
    const name = (m) => esc(m?.profiles?.username || "Debater");
    const round = Math.min(room.rounds || 1, Math.floor((room.turn || 0) / 2) + 1);
    return `
      <article class="post live">
        <div class="vcol">${ICON.eye}<b>LIVE</b></div>
        <div class="pbody" style="padding-bottom:10px">
          <div class="pmeta"><span class="live-label">● LIVE 1v1</span><span>Round ${round} of ${room.rounds || 1}</span><span class="topic">Arena</span></div>
          <h3 class="ptitle">${esc(room.topic)}</h3>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px">
            <b style="color:var(--for)">@${name(seat("For"))}</b><span class="muted">vs</span><b style="color:var(--against)">@${name(seat("Against"))}</b>
            <a class="watch-btn" href="arena.html?watch=${encodeURIComponent(room.id)}">${ICON.eye}Watch</a>
          </div>
        </div>
      </article>`;
  }

  // ---------- CARD ACTIONS ----------
  // Call once per container. getDebate(id) returns the debate object; onChange() re-renders.
  function bindCards(container, { getDebate, onChange }) {
    container.addEventListener("click", async (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      const card = button.closest("[data-debate]");
      if (!card) return;
      const d = getDebate(card.dataset.debate);
      if (!d) return;
      const { sb, user } = await app().ready;

      // Share works for everyone
      if (button.dataset.act === "share") return share(d);
      if (button.dataset.act === "save") {
        let saved = app().store.get("saved", []);
        saved = saved.includes(d.id) ? saved.filter((x) => x !== d.id) : [...saved, d.id];
        app().store.set("saved", saved);
        const on = saved.includes(d.id);
        button.setAttribute("aria-pressed", String(on));
        button.setAttribute("aria-label", on ? "Saved" : "Save");
        app().toast(on ? "Saved. Find it under Saved." : "Removed from Saved.");
        return;
      }
      if (button.dataset.act === "reasons") return togglePanel(card, button, () => reasonsPanel(card, d));
      if (button.dataset.act === "mind") return togglePanel(card, button, () => mindPanel(card, d, onChange));

      if (!user) {
        app().toast(signInLink(), true);
        return;
      }

      // Vote ▲ / ▼ (voting again on the other arrow switches your side)
      if (button.dataset.vote) {
        const side = button.dataset.vote;
        if (d.mine === side) return;
        card.querySelectorAll("[data-vote]").forEach((b) => (b.disabled = true));
        const { error } = await sb.from("debate_votes").upsert(
          { debate_id: d.id, user_id: user.id, vote: side === "a" ? "side_a" : "side_b" },
          { onConflict: "debate_id,user_id" },
        );
        card.querySelectorAll("[data-vote]").forEach((b) => (b.disabled = false));
        if (error) {
          app().toast("Your vote could not be saved. Please try again.", true);
          return;
        }
        if (d.mine === "a") d.votesA--;
        if (d.mine === "b") d.votesB--;
        if (d.mine) d.changed++;
        if (side === "a") d.votesA++;
        else d.votesB++;
        d.total = d.votesA + d.votesB;
        d.mine = side;
        app().toast(`Vote saved: ${esc(side === "a" ? d.a : d.b)}. Now back it up with a reason.`);
        onChange();
        const fresh = container.querySelector(`[data-debate="${CSS.escape(d.id)}"]`);
        const reasonsBtn = fresh?.querySelector('[data-act="reasons"]');
        if (reasonsBtn) togglePanel(fresh, reasonsBtn, () => reasonsPanel(fresh, d), true);
        return;
      }

      // Agree with a reason
      if (button.dataset.agree) {
        button.disabled = true;
        const { data, error } = await sb.rpc("toggle_agree", { p_comment: button.dataset.agree });
        button.disabled = false;
        if (error) {
          app().toast(esc(error.message), true);
          return;
        }
        const count = button.closest(".reason").querySelector("[data-agrees]");
        count.textContent = Number(count.textContent) + (data ? 1 : -1);
        button.setAttribute("aria-pressed", String(!!data));
        button.textContent = data ? "Agreed" : "Agree";
        return;
      }

      // Post a reason
      if (button.dataset.post !== undefined) {
        const box = card.querySelector(".reason-form textarea");
        const content = box.value.trim();
        if (!d.mine) {
          app().toast("Pick a side first (▲ or ▼), then give your reason.", true);
          return;
        }
        if (content.length < 3) {
          box.focus();
          return;
        }
        button.disabled = true;
        const { error } = await sb.from("comments").insert({ debate_id: d.id, author_id: user.id, content });
        button.disabled = false;
        if (error) {
          app().toast("Your reason could not be posted: " + esc(error.message), true);
          return;
        }
        d.reasons++;
        box.value = "";
        app().toast("Reason posted. If people agree, it can become the top reason.");
        card.querySelector('[data-act="reasons"]').innerHTML = `${ICON.chat}${d.reasons} ${d.reasons === 1 ? "reason" : "reasons"}`;
        reasonsPanel(card, d);
        return;
      }

      // "This changed my mind"
      if (button.dataset.convert) {
        button.disabled = true;
        const { data, error } = await sb.rpc("change_my_mind", { p_debate: d.id, p_comment: button.dataset.convert });
        if (error) {
          button.disabled = false;
          app().toast(esc(error.message), true);
          return;
        }
        const to = data === "side_a" ? "a" : "b";
        if (d.mine === "a") d.votesA--;
        if (d.mine === "b") d.votesB--;
        if (to === "a") d.votesA++;
        else d.votesB++;
        d.total = d.votesA + d.votesB;
        d.mine = to;
        d.changed++;
        app().toast(`You switched to ${esc(to === "a" ? d.a : d.b)}. The author gets credit for changing your mind.`);
        onChange();
      }
    });
  }

  function togglePanel(card, button, fill, forceOpen = false) {
    const panel = card.querySelector(".ppanel");
    const open = forceOpen || panel.hidden || button.getAttribute("aria-expanded") !== "true";
    card.querySelectorAll("[data-act][aria-expanded]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    panel.hidden = !open;
    if (!open) return;
    button.setAttribute("aria-expanded", "true");
    fill();
  }

  async function reasonsPanel(card, d) {
    const panel = card.querySelector(".ppanel");
    panel.innerHTML = '<p class="muted" style="margin:0">Loading reasons...</p>';
    const { sb, user } = await app().ready;
    const { data, error } = await sb.rpc("debate_reasons", { p_debate: d.id });
    if (error) {
      panel.innerHTML = '<p class="muted" style="margin:0">Reasons could not be loaded.</p>';
      return;
    }
    const recs = await records((data || []).map((r) => r.author_id));
    const col = (side, label) => {
      const items = (data || []).filter((r) => (r.side === "side_a" ? "a" : r.side === "side_b" ? "b" : null) === side);
      return `
        <div class="reason-col ${side === "a" ? "for" : "against"}">
          <h4>${esc(label).toUpperCase()} · ${items.length}</h4>
          <div class="reason-list">${items.length ? items.map((r) => `
            <div class="reason">
              <p>${esc(r.content)}</p>
              <div class="reason-foot">
                <a class="who" href="member.html?id=${encodeURIComponent(r.author_id)}" style="color:var(--text);font-weight:700">@${esc(r.username || "member")}</a>${titleBadge(recs[r.author_id])}
                <span><span data-agrees>${r.agrees}</span> agree</span>
                ${user && user.id !== r.author_id ? `<button class="agree-btn" type="button" data-agree="${esc(r.comment_id)}" aria-pressed="${r.i_agree}">${r.i_agree ? "Agreed" : "Agree"}</button>` : ""}
              </div>
            </div>`).join("") : '<p class="muted" style="margin:0;font-size:13px">No reasons yet.</p>'}
          </div>
        </div>`;
    };
    panel.innerHTML = `
      <div class="reason-cols">${col("a", d.a)}${col("b", d.b)}</div>
      ${user
        ? `<div class="reason-form"><label class="sr-only" for="r-${esc(d.id)}">Your reason</label><textarea id="r-${esc(d.id)}" maxlength="1000" placeholder="${d.mine ? `Why ${esc(d.mine === "a" ? d.a : d.b)}? Give your reason…` : "Vote first (▲ or ▼), then give your reason…"}"></textarea><button class="btn primary small" type="button" data-post>Post</button></div>`
        : `<p class="muted" style="margin:10px 0 0;font-size:13px">${signInLink()}</p>`}`;
  }

  async function mindPanel(card, d) {
    const panel = card.querySelector(".ppanel");
    const { user } = await app().ready;
    if (!user) {
      panel.innerHTML = `<p class="muted" style="margin:0;font-size:13px">${signInLink()}</p>`;
      return;
    }
    if (!d.mine) {
      panel.innerHTML = '<p class="muted" style="margin:0;font-size:13px">Vote first (▲ or ▼). Then, if a reason from the other side convinces you, switch here and give its author the credit.</p>';
      return;
    }
    const other = d.mine === "a" ? "b" : "a";
    const best = d.top[other];
    if (!best) {
      panel.innerHTML = `<p class="muted" style="margin:0;font-size:13px">Nobody on the ${esc(other === "a" ? d.a : d.b)} side has given a reason yet.</p>`;
      return;
    }
    panel.innerHTML = `
      <div class="mind-box">
        <span class="muted">You voted <b style="color:var(--text)">${esc(d.mine === "a" ? d.a : d.b)}</b>. The best case for <b style="color:var(--text)">${esc(other === "a" ? d.a : d.b)}</b>:</span>
        <div class="reason"><p>“${esc(best.content)}”</p><div class="reason-foot"><b style="color:var(--text)">@${esc(best.username || "member")}</b><span>${best.agrees} agree</span></div></div>
        <div><button class="btn small primary" type="button" data-convert="${esc(best.comment_id)}">This changed my mind</button>
        <button class="btn small ghost" type="button" data-act="reasons">See all reasons</button></div>
      </div>`;
  }

  async function share(d) {
    const url = shareLink(d.id);
    try {
      if (navigator.share) await navigator.share({ title: d.title, text: `${d.title} Pick a side on Voxora.`, url });
      else {
        await navigator.clipboard.writeText(url);
        app().toast("Link copied. Share it anywhere.");
      }
    } catch {}
  }

  // ---------- PAGES (instead of endless scrolling) ----------
  function pagerHTML(page, pages) {
    return `<div class="pager"><span>Page <b>${page}</b> of ${Math.max(1, pages)}</span>
      <button type="button" data-page="prev" aria-label="Previous page" ${page <= 1 ? "disabled" : ""}>${ICON.prev}</button>
      <button type="button" data-page="next" aria-label="Next page" ${page >= pages ? "disabled" : ""}>${ICON.next}</button></div>`;
  }

  // ---------- RIGHT-HAND RAIL ----------
  async function liveRooms(limit = 3) {
    const { sb } = await app().ready;
    if (!sb) return [];
    const fields = "id, topic, turn, rounds, created_at, room_members(user_id, side, profiles(username))";
    let res = await sb.from("debate_rooms").select(fields).eq("status", "live").eq("is_public", true).order("created_at", { ascending: false }).limit(limit);
    if (res.error) res = await sb.from("debate_rooms").select(fields).eq("status", "live").order("created_at", { ascending: false }).limit(limit);
    return res.data || [];
  }

  async function meCardHTML() {
    const { user, profile } = await app().ready;
    if (!user) {
      return `<section class="rail-card"><h2>Earn your title</h2><p class="rail-empty" style="margin-bottom:10px">Win 1v1 debates to climb from Rookie to Grandmaster.</p><a class="btn primary small" href="${app().signInUrl()}">Sign in</a></section>`;
    }
    const rec = (await records([user.id]))[user.id];
    const next = nextTitle(rec);
    const avatar = profile?.avatar_url
      ? `<img src="${esc(profile.avatar_url)}" alt="" onerror="this.onerror=null;this.src='default-avatar.svg'">`
      : `<img src="default-avatar.svg" alt="">`;
    return `
      <section class="rail-card">
        <div class="me-row">${avatar}<span style="flex:1;min-width:0"><b>@${esc(profile?.username || "you")}</b> ${titleBadge(rec)}<br>
          <small>${next ? (next.needsStreak ? `A 10-win streak to ${next.title.name}` : `${next.need} more ${next.need === 1 ? "win" : "wins"} to ${next.title.name}`) : "Top title reached"}</small></span></div>
        <div class="progress"><span style="width:${Math.round((next ? next.progress : 1) * 100)}%"></span></div>
        <div class="mini-stats">
          <div class="mini-stat"><b class="c-warn">${rec.current_streak}</b><small>Streak</small></div>
          <div class="mini-stat"><b>${rec.wins}–${rec.losses}</b><small>1v1 record</small></div>
          <div class="mini-stat"><b class="c-good">${rec.minds_changed}</b><small>Minds changed</small></div>
        </div>
      </section>`;
  }

  async function liveCardRailHTML() {
    const rooms = await liveRooms(3);
    return `
      <section class="rail-card">
        <div style="display:flex;align-items:center;justify-content:space-between"><h2>Live in the Arena</h2>${rooms.length ? `<span style="font-size:11px;font-weight:700;color:var(--against)">● ${rooms.length} LIVE</span>` : ""}</div>
        ${rooms.length
          ? rooms.map((r) => `<a class="rail-row" href="arena.html?watch=${encodeURIComponent(r.id)}"><span>${esc(r.topic)}</span><small>Round ${Math.min(r.rounds || 1, Math.floor((r.turn || 0) / 2) + 1)}</small></a>`).join("")
          : `<p class="rail-empty">No public 1v1s right now. <a class="text-link" href="arena.html">Start one</a>.</p>`}
      </section>`;
  }

  async function debaterOfWeekHTML() {
    const { sb } = await app().ready;
    if (!sb) return "";
    const { data, error } = await sb.rpc("current_debater_of_week");
    const p = !error && (Array.isArray(data) ? data[0] : data);
    if (!p) return "";
    return `
      <section class="rail-card" style="border-color:color-mix(in srgb,var(--warn) 40%,var(--line))">
        <div class="rail-eyebrow c-warn">DEBATER OF THE WEEK</div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><a class="who" style="color:var(--text);font-weight:700;font-size:14px" href="member.html?id=${encodeURIComponent(p.user_id)}">@${esc(p.username || "member")}</a>${titleBadge(p)}<small class="muted" style="margin-left:auto">${p.current_streak} straight ${p.current_streak === 1 ? "win" : "wins"}</small></div>
        ${p.quote ? `<p style="margin:0;font-size:13px;line-height:1.5;color:var(--muted)">“${esc(p.quote)}”</p>` : `<p class="rail-empty">Top of the Hall of Fame this week.</p>`}
      </section>`;
  }

  window.VoxoraFeed = {
    ICON, TITLES, CATEGORY_NAMES, categoryName, titleFor, nextTitle, titleBadge, records,
    loadDebates, enrich, SORTS, cardHTML, liveCardHTML, bindCards, pagerHTML, liveRooms,
    meCardHTML, liveCardRailHTML, debaterOfWeekHTML, timeAgo,
  };
})();

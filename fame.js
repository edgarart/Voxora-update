// Voxora · fame.js — the Hall of Fame: debaters ranked by 1v1 win streak, Debater of the Week, and the titles ladder.
// Load order in fame.html: Supabase library → config.js → app.js → feed.js → fame.js

(async () => {
  const { sb, user } = await window.VoxoraApp.ready;
  const { esc } = window.VoxoraApp;
  const F = window.VoxoraFeed;
  const $ = (id) => document.getElementById(id);
  const PER_PAGE = 10; // one screen

  // Titles ladder (works without the database)
  const myRec = user ? (await F.records([user.id]))[user.id] : null;
  const myTitle = myRec ? F.titleFor(myRec).name : null;
  $("titleLadder").innerHTML = [...F.TITLES].reverse().map((t) => `
    <div class="ladder-row"><span class="ladder-dot" style="background:${t.color}"></span><b style="color:${t.color}">${t.name}${t.name === myTitle ? " · you" : ""}</b><small>${t.rule}</small></div>`).join("");

  F.debaterOfWeekHTML().then((html) => { $("fameDotw").innerHTML = html; });

  if (!sb) {
    $("fameTable").innerHTML = '<div class="floor-empty" style="border:0">The Hall of Fame can\'t load yet: add your Supabase URL and key to config.js.</div>';
    return;
  }

  const { data, error } = await sb.rpc("leaderboard", { p_limit: 100 });
  if (error) {
    $("fameTable").innerHTML = '<div class="floor-empty" style="border:0">The Hall of Fame isn\'t set up yet. Run supabase-floor-features.sql in Supabase.</div>';
    return;
  }
  const rows = data || [];
  let page = 1;

  function render() {
    const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
    const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    $("famePager").innerHTML = rows.length > PER_PAGE ? F.pagerHTML(page, pages) : "";
    $("fameTable").innerHTML = `
      <div class="fame-row head"><span>#</span><span>DEBATER</span><span>STREAK</span><span>RECORD</span><span>BEST STREAK</span></div>
      ${shown.length ? shown.map((r, i) => {
        const me = user && r.user_id === user.id;
        return `<a class="fame-row${me ? " me" : ""}" href="${me ? "profile.html" : "member.html?id=" + encodeURIComponent(r.user_id)}">
          <b class="muted">${(page - 1) * PER_PAGE + i + 1}</b>
          <span class="fame-who"><b>@${esc(r.username || "member")}${me ? " (you)" : ""}</b>${F.titleBadge(r)}</span>
          <b class="c-warn">${r.current_streak} ${r.current_streak === 1 ? "win" : "wins"}</b>
          <span class="muted">${r.wins}–${r.losses}${r.draws ? "–" + r.draws : ""}</span>
          <span class="muted">${r.best_streak}</span>
        </a>`;
      }).join("") : '<div class="floor-empty" style="border:0">Nobody has finished a 1v1 yet. <a class="text-link" href="arena.html">Be the first</a>.</div>'}`;
  }

  $("famePager").addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (!b || b.disabled) return;
    page += b.dataset.page === "next" ? 1 : -1;
    render();
  });

  render();
})();

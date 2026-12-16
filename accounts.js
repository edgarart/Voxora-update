// Voxora · accounts.js — everything accounts.html needs
// The People page: search members and open their profiles.
//
// How this file is organised:
//   1. Settings and helpers      (small tools used below)
//   2. Your account              (connects to Supabase, finds who is signed in)
//   3. Page shell                (theme, top bar, sidebar, phone menu, footer)
//   4. People search
//
// Load order in accounts.html: Supabase library → config.js → accounts.js

(async () => {
  // ═══════════════════════════════════════════════════════════
  // 1. SETTINGS AND HELPERS
  // ═══════════════════════════════════════════════════════════

  const cfg = window.VOXORA_CONFIG || {}; // from config.js
  const DEFAULT_AVATAR = "default-avatar.svg"; // picture for members without a photo
  const $ = (id) => document.getElementById(id);

  // Remember small things in this browser (theme, saved debates…)
  const store = {
    get(key, fallback) {
      try {
        return JSON.parse(localStorage.getItem("voxora_" + key)) ?? fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem("voxora_" + key, JSON.stringify(value));
      } catch {}
    },
  };

  // Make text safe to show inside a message
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );

  // Treat empty values and placeholder words like "null" as "not set"
  function clean(value) {
    const text = String(value ?? "").trim();
    return ["", "null", "nullable", "undefined", "none"].includes(text.toLowerCase()) ? "" : text;
  }

  // Tidy a profile row so every page shows the same thing
  function tidy(member) {
    if (!member) return member;
    const out = { ...member };
    ["username", "full_name", "bio", "location", "website", "avatar_url"].forEach((key) => {
      if (key in out) out[key] = clean(out[key]) || null;
    });
    return out;
  }

  // Display name if set, otherwise the username
  function displayName(member) {
    const p = tidy(member);
    return p?.full_name || p?.username || "Voxora member";
  }

  // Put a member's photo (or the default picture) into an <img> in the page
  function setAvatar(img, member) {
    if (!img) return;
    const p = tidy(member);
    img.onerror = () => {
      img.onerror = null;
      img.src = DEFAULT_AVATAR;
    };
    img.src = p?.avatar_url || DEFAULT_AVATAR;
    img.alt = `${displayName(p)}'s profile photo`;
  }

  // Copy a <template> from this page, then fill its parts by data-f name
  function fromTemplate(id) {
    return document.getElementById(id).content.firstElementChild.cloneNode(true);
  }
  function fill(root, values) {
    Object.entries(values).forEach(([key, value]) => {
      root.querySelectorAll(`[data-f="${key}"]`).forEach((el) => {
        el.textContent = value ?? "";
      });
    });
    return root;
  }

  // Show exactly one of several sections (by id) and hide the rest
  function showOnly(ids, visible) {
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = id !== visible;
    });
  }

  // The message bar at the top of the page (#liveMessage in the HTML)
  function toast(message, isError = false) {
    const bar = $("liveMessage");
    if (!bar) return;
    bar.innerHTML = message;
    bar.classList.toggle("is-error", isError);
    bar.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      bar.hidden = true;
    }, 6000);
  }

  // Link to the sign-in page that brings you back here afterwards
  function signInUrl() {
    const here = location.pathname.split("/").pop() + location.search;
    return "signin.html?next=" + encodeURIComponent(here || "index.html");
  }

  // ═══════════════════════════════════════════════════════════
  // 2. YOUR ACCOUNT (connect to Supabase, find who is signed in)
  // ═══════════════════════════════════════════════════════════

  let sb = null;
  if (
    window.supabase?.createClient &&
    cfg.supabaseUrl?.startsWith("https://") &&
    cfg.supabaseAnonKey &&
    !cfg.supabaseAnonKey.includes("YOUR_")
  ) {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  }

  let user = null;
  let profile = null;
  if (sb) {
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
    if (user) {
      const { data: row } = await sb
        .from("profiles")
        .select("id, username, full_name, bio, location, website, avatar_url")
        .eq("id", user.id)
        .maybeSingle();
      profile = tidy(row || { id: user.id, username: user.user_metadata?.username || null });
      if (!profile.username && user.user_metadata?.username)
        profile.username = clean(user.user_metadata.username) || null;
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 3. PAGE SHELL (theme, top bar, sidebar, phone menu, footer)
  // ═══════════════════════════════════════════════════════════

  // Theme switch
  document.documentElement.dataset.theme = store.get("theme", "dark");
  $("themeToggle").onclick = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    store.set("theme", next);
  };

  // Notifications button
  $("notifyBtn").onclick = () =>
    toast("You're all caught up. New replies and follows will appear here once notifications are connected.");

  // Footer
  $("footerYear").textContent = new Date().getFullYear();
  $("contactLink").href = `mailto:${encodeURIComponent(cfg.contactEmail || "voxorake@gmail.com")}`;

  // Top bar: "Sign in" button, or your photo
  $("topSignIn").href = signInUrl();
  $("topSignIn").hidden = !!user;
  $("topProfile").hidden = !user;
  if (user) setAvatar($("topPhoto"), profile);

  // Sidebar account box: "Sign in", or your photo and name
  $("miniProfile").href = user ? "profile.html" : signInUrl();
  $("miniProfile").classList.toggle("signed-out", !user);
  $("miniIcon").hidden = !!user;
  $("miniPhoto").hidden = !user;
  if (user) setAvatar($("miniPhoto"), profile);
  $("miniName").textContent = user ? displayName(profile) : "Sign in";
  $("miniSub").textContent = user
    ? profile?.username
      ? "@" + profile.username
      : "View your profile"
    : "or create an account";

  // Phone "More" menu
  const sidebar = document.querySelector(".sidebar");
  const moreButton = document.querySelector(".nav-more");
  const moreSheet = $("moreSheet");
  const setMoreOpen = (open) => {
    sidebar.classList.toggle("more-open", open);
    moreButton.setAttribute("aria-expanded", String(open));
  };
  moreButton.onclick = (event) => {
    event.stopPropagation();
    setMoreOpen(!sidebar.classList.contains("more-open"));
  };
  document.addEventListener("click", (event) => {
    if (!moreSheet.contains(event.target)) setMoreOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setMoreOpen(false);
  });

  // ═══════════════════════════════════════════════════════════
  // 4. PEOPLE SEARCH
  // ═══════════════════════════════════════════════════════════

  async function accountsPage() {
    const SECTIONS = [
      "accountsLoading",
      "accountsOffline",
      "accountsSignIn",
      "accountsError",
      "accountsNone",
    ];
    const grid = $("accountGrid");
    const countTag = $("accountCount");
    if (!sb) {
      countTag.textContent = "0 members";
      return showOnly(SECTIONS, "accountsOffline");
    }
    let timer = null;

    async function search(term) {
      showOnly(SECTIONS, "accountsLoading");
      grid.replaceChildren();
      let query = sb
        .from("profiles")
        .select("id, username, full_name, bio, avatar_url")
        .order("username", { ascending: true })
        .limit(60);
      if (user) query = query.neq("id", user.id);
      const clean = term
        .trim()
        .replace(/[,%()*]/g, " ")
        .trim();
      if (clean) query = query.or(`username.ilike.%${clean}%,full_name.ilike.%${clean}%`);
      const { data: rows, error } = await query;
      const data = (rows || []).map(tidy);

      if (error) {
        countTag.textContent = "0 members";
        if (!user) $("accountsSignInLink").href = signInUrl();
        return showOnly(SECTIONS, user ? "accountsError" : "accountsSignIn");
      }

      // Follower counts (uses the profile_follower_counts view if your database has it)
      const counts = {};
      if (data.length) {
        const { data: rows } = await sb
          .from("profile_follower_counts")
          .select("profile_id, follower_count")
          .in(
            "profile_id",
            data.map((p) => p.id),
          );
        (rows || []).forEach((r) => {
          counts[r.profile_id] = Number(r.follower_count);
        });
      }

      countTag.textContent = `${data.length} member${data.length === 1 ? "" : "s"}`;
      showOnly(SECTIONS, data.length ? null : "accountsNone");
      grid.replaceChildren(
        ...data.map((p) => {
          const card = fromTemplate("accountCardTpl");
          card.href = "member.html?id=" + encodeURIComponent(p.id);
          setAvatar(card.querySelector("img"), p);
          fill(card, {
            name: displayName(p),
            handle: p.username ? "@" + p.username : "",
            bio: p.bio || "Voxora member",
            followers: counts[p.id] ?? 0,
            followersWord: counts[p.id] === 1 ? "follower" : "followers",
          });
          card.querySelector(".follower-tag").hidden = counts[p.id] === undefined;
          return card;
        }),
      );
    }

    $("accountSearch").addEventListener("input", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => search(event.target.value), 300);
    });
    search("");
  }

  await accountsPage();
})();

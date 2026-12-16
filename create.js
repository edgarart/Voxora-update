// Voxora · create.js — everything create.html needs
// The Start a debate page: publishes the form in create.html.
//
// How this file is organised:
//   1. Settings and helpers      (small tools used below)
//   2. Your account              (connects to Supabase, finds who is signed in)
//   3. Page shell                (theme, top bar, sidebar, phone menu, footer)
//   4. Create page: publish a new debate
//
// Load order in create.html: Supabase library → config.js → create.js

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
  // 4. CREATE PAGE: PUBLISH A NEW DEBATE
  // ═══════════════════════════════════════════════════════════

  // Categories: saved in lowercase in the database, shown with nice names
  const CATEGORY_NAMES = {
    technology: "Technology",
    society: "Society",
    philosophy: "Philosophy",
    politics: "Politics",
    science: "Science",
    culture: "Culture",
    economics: "Economics",
    environment: "Environment",
    education: "Education",
    niche: "Niche & Unusual",
  };
  const categoryName = (c) => CATEGORY_NAMES[String(c || "").toLowerCase()] || c || "General";
  const categoryKey = (name) =>
    Object.keys(CATEGORY_NAMES).find((k) => CATEGORY_NAMES[k] === name) || String(name || "").toLowerCase();

  const signInMessage = () => `<a href="${signInUrl()}">Sign in or create an account</a> to do that.`;

  // ---------- PUBLISH A NEW DEBATE ----------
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
})();

// Voxora · app.js — shared by every page.
// Connects to Supabase and shows who is signed in:
//   signed out → "Sign in" button in the top bar and sidebar
//   signed in  → your photo/initial, linking to your profile
// Also handles the theme switch, notifications button and footer.
// Other scripts can use:  await window.VoxoraApp.ready  →  { sb, user, profile }

(() => {
  const cfg = window.VOXORA_CONFIG || {};
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem("voxora_" + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("voxora_" + k, JSON.stringify(v)); } catch {} },
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  let sb = null;
  if (
    window.supabase?.createClient &&
    cfg.supabaseUrl?.startsWith("https://") &&
    cfg.supabaseAnonKey &&
    !cfg.supabaseAnonKey.includes("YOUR_")
  ) {
    sb = window.voxoraSb || window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    window.voxoraSb = sb;
  }

  // Picture shown when a member hasn't uploaded one
  const DEFAULT_AVATAR = "default-avatar.svg";

  // Treat empty values and placeholder words like "nullable" or "null" as "not set"
  function clean(value) {
    const text = String(value ?? "").trim();
    return ["", "null", "nullable", "undefined", "none"].includes(text.toLowerCase()) ? "" : text;
  }

  // Tidy a profile row so every page shows the same thing
  function tidy(profile) {
    if (!profile) return profile;
    const out = { ...profile };
    ["username", "full_name", "bio", "location", "website", "avatar_url"].forEach((key) => {
      if (key in out) out[key] = clean(out[key]) || null;
    });
    return out;
  }

  // Display name if set, otherwise the username
  function displayName(profile) {
    const p = tidy(profile);
    return p?.full_name || p?.username || "Voxora member";
  }

  // Put a member's photo (or the default picture) into an <img> that's already in the page
  function setAvatar(img, profile) {
    if (!img) return;
    const p = tidy(profile);
    img.onerror = () => { img.onerror = null; img.src = DEFAULT_AVATAR; };
    img.src = p?.avatar_url || DEFAULT_AVATAR;
    img.alt = `${displayName(p)}'s profile photo`;
  }

  // Copy a <template> from the page. Fill its parts by data-f name: fill(el, { title: "…" })
  function fromTemplate(id) {
    return document.getElementById(id).content.firstElementChild.cloneNode(true);
  }
  function fill(root, values) {
    Object.entries(values).forEach(([key, value]) => {
      root.querySelectorAll(`[data-f="${key}"]`).forEach((el) => { el.textContent = value ?? ""; });
    });
    return root;
  }

  // Show exactly one of several page sections (by id); hide the rest
  function showOnly(ids, visible) {
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = id !== visible;
    });
  }

  // The message bar at the top of each page (written in the page's HTML as #liveMessage)
  function toast(html, isError = false) {
    let bar = document.getElementById("liveMessage");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "liveMessage";
      bar.className = "notice live-message";
      bar.setAttribute("role", "status");
      bar.setAttribute("aria-live", "polite");
      (document.getElementById("pageContent") || document.body).prepend(bar);
    }
    bar.innerHTML = html;
    bar.classList.toggle("is-error", isError);
    bar.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { bar.hidden = true; }, 6000);
  }

  // Link to the sign-in page that brings you back here afterwards
  function signInUrl() {
    const here = location.pathname.split("/").pop() + location.search;
    return "signin.html?next=" + encodeURIComponent(here || "index.html");
  }

  async function loadUser() {
    if (!sb) return { sb, user: null, profile: null };
    const { data } = await sb.auth.getSession();
    const user = data.session?.user || null;
    let profile = null;
    if (user) {
      const { data: row } = await sb
        .from("profiles")
        .select("id, username, full_name, bio, location, website, avatar_url")
        .eq("id", user.id)
        .maybeSingle();
      profile = tidy(row || { id: user.id, username: user.user_metadata?.username || null });
      if (!profile.username && user.user_metadata?.username) profile.username = clean(user.user_metadata.username) || null;
    }
    return { sb, user, profile };
  }

  const ready = loadUser();

  window.VoxoraApp = { ready, store, esc, clean, tidy, displayName, setAvatar, fromTemplate, fill, showOnly, toast, signInUrl, DEFAULT_AVATAR };

  function setupShell({ user, profile }) {
    // Theme
    document.documentElement.dataset.theme = store.get("theme", "dark");
    const theme = document.getElementById("themeToggle");
    if (theme) theme.onclick = () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      store.set("theme", next);
    };

    // Notifications
    const notify = document.getElementById("notifyBtn");
    if (notify) notify.onclick = () => toast("You're all caught up. New replies and follows will appear here once notifications are connected.");

    // Footer
    const yr = document.getElementById("footerYear");
    if (yr) yr.textContent = new Date().getFullYear();
    const cl = document.getElementById("contactLink");
    if (cl) cl.href = `mailto:${encodeURIComponent(cfg.contactEmail || "voxorake@gmail.com")}`;

    // Top bar: Sign in button or your avatar
    const topSignIn = document.getElementById("topSignIn");
    const topProfile = document.getElementById("topProfile");
    if (topSignIn) {
      topSignIn.href = signInUrl();
      topSignIn.hidden = !!user;
    }
    if (topProfile) {
      topProfile.hidden = !user;
      if (user) setAvatar(document.getElementById("topPhoto"), profile);
    }

    // Phone "More" menu (its links are written in each page's HTML)
    const sidebar = document.querySelector(".sidebar");
    const moreBtn = document.querySelector(".nav-more");
    const sheet = document.getElementById("moreSheet");
    if (sidebar && moreBtn && sheet) {
      const setOpen = (open) => {
        sidebar.classList.toggle("more-open", open);
        moreBtn.setAttribute("aria-expanded", String(open));
      };
      moreBtn.onclick = (e) => { e.stopPropagation(); setOpen(!sidebar.classList.contains("more-open")); };
      document.addEventListener("click", (e) => { if (!sheet.contains(e.target)) setOpen(false); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
    }

    // Sidebar account box: "Sign in" or your photo and name (layout is in each page's HTML)
    const mini = document.getElementById("miniProfile");
    if (mini) {
      mini.href = user ? "profile.html" : signInUrl();
      mini.classList.toggle("signed-out", !user);
      document.getElementById("miniIcon").hidden = !!user;
      const photo = document.getElementById("miniPhoto");
      photo.hidden = !user;
      if (user) setAvatar(photo, profile);
      document.getElementById("miniName").textContent = user ? displayName(profile) : "Sign in";
      document.getElementById("miniSub").textContent = user
        ? (profile?.username ? "@" + profile.username : "View your profile")
        : "or create an account";
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    // Paint the theme straight away, then fill in the account details
    document.documentElement.dataset.theme = store.get("theme", "dark");
    setupShell(await ready);
  });
})();

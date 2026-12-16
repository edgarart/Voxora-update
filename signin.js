// Voxora · signin.js — everything signin.html needs
// The sign-in page: sign in, create an account, or reset a password.
//
// How this file is organised:
//   1. Settings and helpers      (small tools used below)
//   2. Your account              (connects to Supabase, finds who is signed in)
//   3. Page shell                (theme, top bar, sidebar, phone menu, footer)
//   4. Sign in, create an account, reset a password
//
// Load order in signin.html: Supabase library → config.js → signin.js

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
  // 4. SIGN IN, CREATE AN ACCOUNT, RESET A PASSWORD
  // ═══════════════════════════════════════════════════════════

  const params = new URLSearchParams(location.search);

  // Only allow going back to a page on this site (e.g. "debates.html" or "member.html?id=...")
  function nextPage() {
    const next = params.get("next") || "profile.html";
    return /^[a-z0-9-]+\.html(\?[^\s]*)?$/i.test(next) ? next : "profile.html";
  }

  const panels = { form: $("authCard"), done: $("signedInCard"), reset: $("resetCard") };
  function show(name) {
    Object.entries(panels).forEach(([key, el]) => {
      if (el) el.hidden = key !== name;
    });
  }

  if (!sb) {
    $("authMessage").textContent =
      "Accounts aren't connected yet: add your Supabase URL and key to config.js.";
    return;
  }

  // ---------- PASSWORD RESET LINK FROM EMAIL ----------
  sb.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") show("reset");
  });

  $("resetForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = $("newPassword").value;
    if (password.length < 8) {
      $("resetMessage").textContent = "Use at least 8 characters.";
      return;
    }
    const { error } = await sb.auth.updateUser({ password });
    $("resetMessage").textContent = error ? error.message : "Password updated. You're signed in.";
    if (!error) setTimeout(() => (location.href = "profile.html"), 900);
  });

  // ---------- ALREADY SIGNED IN ----------
  if (user && params.get("mode") !== "reset") {
    $("signedInName").textContent = displayName(profile);
    show("done");
  } else {
    show("form");
  }

  $("signOutButton")?.addEventListener("click", async () => {
    await sb.auth.signOut();
    location.reload();
  });

  // ---------- SIGN IN / CREATE ACCOUNT TABS ----------
  let mode = params.get("mode") === "signup" ? "signup" : "signin";
  function setMode(newMode) {
    mode = newMode;
    const signup = mode === "signup";
    document.querySelectorAll("[data-mode]").forEach((tab) => {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle("selected", active);
      tab.setAttribute("aria-selected", String(active));
    });
    $("usernameField").hidden = !signup;
    $("authUsername").required = signup;
    $("authPassword").autocomplete = signup ? "new-password" : "current-password";
    $("authTitle").textContent = signup ? "Create your account" : "Welcome back";
    $("authSubmit").textContent = signup ? "Create account" : "Sign in";
    $("forgotButton").hidden = signup;
    $("authMessage").textContent = "";
  }
  document
    .querySelectorAll("[data-mode]")
    .forEach((tab) => tab.addEventListener("click", () => setMode(tab.dataset.mode)));
  setMode(mode);

  // ---------- SUBMIT ----------
  $("authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    const message = $("authMessage");
    const submit = $("authSubmit");
    message.textContent = "";
    submit.disabled = true;

    try {
      if (mode === "signup") {
        const username = $("authUsername").value.trim().toLowerCase();
        if (!/^[a-z0-9_]{3,24}$/.test(username))
          throw new Error("Username must be 3–24 letters, numbers or underscores.");
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");

        // Is the username free?
        const { data: taken } = await sb.from("profiles").select("id").eq("username", username).maybeSingle();
        if (taken) throw new Error("That username is taken. Try another one.");

        submit.textContent = "Creating account...";
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username } } });
        if (error) throw error;

        if (data.session) {
          // Make sure the profile row exists (your database may already do this)
          await sb.from("profiles").upsert({ id: data.user.id, username }, { onConflict: "id" });
          message.textContent = "Account created! Taking you to your profile...";
          setTimeout(() => (location.href = "profile.html"), 700);
        } else {
          setMode("signin");
          $("authMessage").textContent =
            "Account created! Check your email to confirm your address, then sign in here.";
        }
      } else {
        submit.textContent = "Signing in...";
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        message.textContent = "Signed in! Taking you back...";
        setTimeout(() => (location.href = nextPage()), 500);
      }
    } catch (error) {
      message.textContent = error.message || "Something went wrong. Please try again.";
    } finally {
      submit.disabled = false;
      submit.textContent = mode === "signup" ? "Create account" : "Sign in";
    }
  });

  // ---------- FORGOT PASSWORD ----------
  $("forgotButton").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    if (!email) {
      $("authMessage").textContent =
        "Type your email address above first, then click “Forgot password?” again.";
      $("authEmail").focus();
      return;
    }
    const redirectTo = location.href.split("?")[0] + "?mode=reset";
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
    $("authMessage").textContent = error
      ? error.message
      : `If ${email} has an account, a reset link is on its way. Open it on this device.`;
  });

  if (params.get("mode") === "reset" && user) show("reset");
  if (params.get("signedout")) toast("You've been signed out.");
})();

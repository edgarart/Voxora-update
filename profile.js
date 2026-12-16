// Voxora · profile.js — everything profile.html needs
// Your profile: photo, bio, followers, and the edit form (all laid out in profile.html).
//
// How this file is organised:
//   1. Settings and helpers      (small tools used below)
//   2. Your account              (connects to Supabase, finds who is signed in)
//   3. Page shell                (theme, top bar, sidebar, phone menu, footer)
//   4. Your profile
//
// Load order in profile.html: Supabase library → config.js → profile.js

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
  // 4. YOUR PROFILE
  // ═══════════════════════════════════════════════════════════

  // ---------- PROFILE HELPERS ----------
  async function followCounts(userId) {
    const [followers, following] = await Promise.all([
      sb.from("profile_follows").select("*", { count: "exact", head: true }).eq("following_id", userId),
      sb.from("profile_follows").select("*", { count: "exact", head: true }).eq("follower_id", userId),
    ]);
    return { followers: followers.count || 0, following: following.count || 0 };
  }

  function safeWebsite(url) {
    try {
      const u = new URL(url);
      return ["http:", "https:"].includes(u.protocol) ? u.href : null;
    } catch {
      return null;
    }
  }

  // Fill the profile header that's written in profile.html / member.html
  function fillProfile(p, counts) {
    setAvatar($("profilePhoto"), p);
    $("profileName").textContent = displayName(p);
    $("profileHandle").hidden = !p.username;
    $("profileHandle").textContent = p.username ? "@" + p.username : "";
    $("profileBio").textContent = p.bio || "No bio yet.";
    $("profileLocation").hidden = !p.location;
    $("profileLocation").textContent = p.location || "";
    const website = safeWebsite(p.website);
    $("profileWebsite").hidden = !website;
    if (website) {
      $("profileWebsite").href = website;
      $("profileWebsite").textContent = new URL(website).hostname + " ↗";
    }
    $("followerCount").textContent = counts.followers;
    $("followingCount").textContent = counts.following;
  }

  // Click "Followers" / "Following" to see who they are
  function setupLists(userId) {
    const panel = $("peopleList");
    const body = $("peopleListBody");
    const status = $("peopleListStatus");
    document.querySelectorAll("[data-list]").forEach((button) => {
      button.addEventListener("click", async () => {
        const which = button.dataset.list;
        $("peopleListTitle").textContent = which === "followers" ? "Followers" : "Following";
        panel.hidden = false;
        body.replaceChildren();
        status.textContent = "Loading...";
        const column = which === "followers" ? "follower_id" : "following_id";
        const filter = which === "followers" ? "following_id" : "follower_id";
        const { data: links } = await sb.from("profile_follows").select(column).eq(filter, userId).limit(200);
        const ids = (links || []).map((l) => l[column]);
        if (!ids.length) {
          status.textContent = which === "followers" ? "No followers yet." : "Not following anyone yet.";
          return;
        }
        const { data: people } = await sb
          .from("profiles")
          .select("id, username, full_name, avatar_url")
          .in("id", ids);
        status.textContent = "";
        body.replaceChildren(
          ...(people || []).map(tidy).map((p) => {
            const row = fromTemplate("personRowTpl");
            row.href = "member.html?id=" + encodeURIComponent(p.id);
            setAvatar(row.querySelector("img"), p);
            fill(row, { name: displayName(p), handle: p.username ? "@" + p.username : "" });
            return row;
          }),
        );
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
    $("closeList").addEventListener("click", () => (panel.hidden = true));
  }

  // ---------- YOUR PROFILE ----------
  async function myProfilePage() {
    const SECTIONS = ["profileLoading", "profileOffline", "signinPrompt", "profileCard"];
    if (!sb) return showOnly(SECTIONS, "profileOffline");
    if (!user) {
      $("signinPromptLink").href = signInUrl();
      return showOnly(SECTIONS, "signinPrompt");
    }

    let p = tidy(profile);
    const counts = await followCounts(user.id);
    fillProfile(p, counts);
    showOnly(SECTIONS, "profileCard");
    setupLists(user.id);

    // Edit form: fill the fields that are already in the page
    let photoFile = null;
    function fillForm() {
      setAvatar($("editPhotoPreview"), p);
      $("editName").value = p.full_name || "";
      $("editUsername").value = p.username || "";
      $("editBio").value = p.bio || "";
      $("editLocation").value = p.location || "";
      $("editWebsite").value = p.website || "";
      $("editMessage").textContent = "";
      photoFile = null;
    }

    $("editButton").onclick = () => {
      fillForm();
      $("editCard").hidden = false;
      $("editCard").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    $("cancelEdit").onclick = () => ($("editCard").hidden = true);
    $("signOutButton").onclick = async () => {
      await sb.auth.signOut();
      location.href = "signin.html?signedout=1";
    };

    $("photoInput").onchange = () => {
      const file = $("photoInput").files[0];
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
        $("editMessage").textContent = "Choose a JPG, PNG or WebP image under 5 MB.";
        return;
      }
      photoFile = file;
      $("editPhotoPreview").src = URL.createObjectURL(file);
      $("editMessage").textContent = "Photo ready. Click Save profile to upload it.";
    };

    $("editForm").onsubmit = async (event) => {
      event.preventDefault();
      const message = $("editMessage");
      const save = $("saveButton");
      const username = $("editUsername").value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(username)) {
        message.textContent = "Username must be 3–24 letters, numbers or underscores.";
        return;
      }
      const website = $("editWebsite").value.trim();
      if (website && !safeWebsite(website)) {
        message.textContent = "Website must start with https://";
        return;
      }
      save.disabled = true;
      save.textContent = "Saving...";
      try {
        let avatarUrl = p.avatar_url || null;
        if (photoFile) {
          const ext = photoFile.name.split(".").pop().toLowerCase();
          const path = `${user.id}/avatar-${Date.now()}.${ext}`;
          const { error: upErr } = await sb.storage
            .from("avatars")
            .upload(path, photoFile, { upsert: true, contentType: photoFile.type });
          if (upErr) throw new Error("Photo upload failed: " + upErr.message);
          avatarUrl = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
        }
        const updates = {
          id: user.id,
          username,
          full_name: $("editName").value.trim() || null,
          bio: $("editBio").value.trim() || null,
          location: $("editLocation").value.trim() || null,
          website: website || null,
          avatar_url: avatarUrl,
        };
        const { error } = await sb.from("profiles").upsert(updates, { onConflict: "id" });
        if (error)
          throw new Error(error.message.includes("duplicate") ? "That username is taken." : error.message);
        p = { ...p, ...updates };
        fillProfile(p, counts);
        $("editCard").hidden = true;
        toast("Profile saved.");
        setTimeout(() => location.reload(), 900); // refresh the sidebar and top bar picture
      } catch (error) {
        message.textContent = error.message;
      } finally {
        save.disabled = false;
        save.textContent = "Save profile";
      }
    };
  }

  await myProfilePage();
})();

// Voxora · people.js — your profile, other members' profiles, and the Accounts search.
// Used on profile.html, member.html and accounts.html (each page has data-page on <body>).

(async () => {
  const page = document.body.dataset.page;
  const { sb, user, profile: myProfile } = await window.VoxoraApp.ready;
  const { esc, tidy, displayName, avatarHTML, toast, signInUrl } = window.VoxoraApp;
  const $ = (id) => document.getElementById(id);
  const content = $("peopleContent");

  if (!sb) {
    content.innerHTML = '<div class="empty">Accounts aren\'t connected yet: add your Supabase URL and key to config.js.</div>';
    return;
  }

  // ---------- SHARED HELPERS ----------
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

  // The profile header used on both your profile and other members' profiles
  function profileHeader(p, counts, actionsHTML) {
    const website = safeWebsite(p.website);
    return `
      <section class="card profile-card">
        ${avatarHTML(p, "avatar-large avatar-initial")}
        <div class="profile-info">
          <h2 class="profile-name">${esc(displayName(p))}</h2>
          ${p.username ? `<p class="profile-handle">@${esc(p.username)}</p>` : ""}
          <p class="profile-bio">${esc(p.bio || "No bio yet.")}</p>
          <div class="profile-extra">
            ${p.location ? `<span>${esc(p.location)}</span>` : ""}
            ${website ? `<a href="${esc(website)}" target="_blank" rel="noopener noreferrer">${esc(new URL(website).hostname)} ↗</a>` : ""}
          </div>
          <div class="follow-counts">
            <button type="button" class="count-btn" data-list="followers"><b id="followerCount">${counts.followers}</b> Followers</button>
            <button type="button" class="count-btn" data-list="following"><b id="followingCount">${counts.following}</b> Following</button>
          </div>
          <div class="actions profile-actions">${actionsHTML}</div>
        </div>
      </section>
      <section class="card people-list hidden" id="peopleList">
        <div class="room-top"><h2 id="peopleListTitle">Followers</h2><button class="btn ghost small" type="button" id="closeList">Close</button></div>
        <div id="peopleListBody"></div>
      </section>`;
  }

  // Click "Followers" / "Following" to see who they are
  function setupLists(userId) {
    document.querySelectorAll("[data-list]").forEach((button) => {
      button.addEventListener("click", async () => {
        const which = button.dataset.list;
        const panel = $("peopleList");
        const body = $("peopleListBody");
        $("peopleListTitle").textContent = which === "followers" ? "Followers" : "Following";
        panel.classList.remove("hidden");
        body.innerHTML = '<p class="muted">Loading...</p>';
        const column = which === "followers" ? "follower_id" : "following_id";
        const filter = which === "followers" ? "following_id" : "follower_id";
        const { data: links } = await sb.from("profile_follows").select(column).eq(filter, userId).limit(200);
        const ids = (links || []).map((l) => l[column]);
        if (!ids.length) {
          body.innerHTML = `<p class="muted">${which === "followers" ? "No followers yet." : "Not following anyone yet."}</p>`;
          return;
        }
        const { data: people } = await sb.from("profiles").select("id, username, full_name, avatar_url").in("id", ids);
        body.innerHTML = (people || []).map(tidy)
          .map((p) => `<a class="person-row" href="member.html?id=${encodeURIComponent(p.id)}">${avatarHTML(p)}<span><b>${esc(displayName(p))}</b>${p.username ? `<small>@${esc(p.username)}</small>` : ""}</span></a>`)
          .join("");
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
    $("closeList")?.addEventListener("click", () => $("peopleList").classList.add("hidden"));
  }

  // =================================================================
  // YOUR PROFILE (profile.html)
  // =================================================================
  async function myProfilePage() {
    if (!user) {
      content.innerHTML = `
        <div class="card signin-prompt">
          <span class="tag purple">YOUR PROFILE</span>
          <h2>Sign in to see your profile</h2>
          <p>Your profile shows your photo, bio, followers and the people you follow.</p>
          <div class="actions"><a class="btn primary" href="${signInUrl()}">Sign in</a><a class="btn" href="signin.html?mode=signup">Create an account</a></div>
        </div>`;
      return;
    }

    let p = tidy(myProfile);
    const counts = await followCounts(user.id);

    function render() {
      content.innerHTML = profileHeader(p, counts, `
          <button class="btn primary" type="button" id="editButton">Edit profile</button>
          <button class="btn ghost" type="button" id="signOutButton">Sign out</button>`) + `
        <section class="card hidden" id="editCard">
          <h2>Edit your profile</h2>
          <form id="editForm" class="edit-form">
            <div class="edit-photo">
              ${avatarHTML(p, "avatar-large avatar-initial")}
              <div>
                <label class="btn small" for="photoInput">Choose photo</label>
                <input id="photoInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden">
                <p class="muted small-note">JPG, PNG or WebP · up to 5 MB</p>
              </div>
            </div>
            <div class="grid two">
              <div class="field"><label for="editName">Display name</label><input id="editName" maxlength="80" value="${esc(p.full_name || "")}" placeholder="Your name"></div>
              <div class="field"><label for="editUsername">Username</label><input id="editUsername" maxlength="24" value="${esc(p.username || "")}" placeholder="your_username" required></div>
            </div>
            <div class="field"><label for="editBio">Bio</label><textarea id="editBio" maxlength="300" placeholder="What should the Voxora community know about you?">${esc(p.bio || "")}</textarea></div>
            <div class="grid two">
              <div class="field"><label for="editLocation">Location</label><input id="editLocation" maxlength="80" value="${esc(p.location || "")}" placeholder="City, country"></div>
              <div class="field"><label for="editWebsite">Website or social link</label><input id="editWebsite" type="url" maxlength="200" value="${esc(p.website || "")}" placeholder="https://..."></div>
            </div>
            <div class="actions"><button class="btn primary" type="submit" id="saveButton">Save profile</button><button class="btn ghost" type="button" id="cancelEdit">Cancel</button></div>
            <p class="muted small-note" id="editMessage" role="status"></p>
          </form>
        </section>`;
      setupLists(user.id);
      bind();
    }

    function bind() {
      let photoFile = null;
      $("editButton").onclick = () => {
        $("editCard").classList.remove("hidden");
        $("editCard").scrollIntoView({ behavior: "smooth", block: "start" });
      };
      $("cancelEdit").onclick = () => $("editCard").classList.add("hidden");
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
        const preview = document.querySelector("#editCard .avatar-large");
        preview.outerHTML = `<img class="avatar-large avatar-initial" src="${URL.createObjectURL(file)}" alt="New profile photo">`;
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
            const { error: upErr } = await sb.storage.from("avatars").upload(path, photoFile, { upsert: true, contentType: photoFile.type });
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
          if (error) throw new Error(error.message.includes("duplicate") ? "That username is taken." : error.message);
          p = { ...p, ...updates };
          render();
          toast("Profile saved.");
          // Refresh the sidebar and top bar picture
          setTimeout(() => location.reload(), 900);
        } catch (error) {
          message.textContent = error.message;
          save.disabled = false;
          save.textContent = "Save profile";
        }
      };
    }

    render();
  }

  // =================================================================
  // SOMEONE ELSE'S PROFILE (member.html?id=...)
  // =================================================================
  async function memberPage() {
    const id = new URLSearchParams(location.search).get("id");
    if (!id) {
      content.innerHTML = '<div class="empty">No member selected. <a href="accounts.html" style="color:var(--accent)">Find someone on Accounts</a>.</div>';
      return;
    }
    if (user && id === user.id) {
      location.replace("profile.html");
      return;
    }

    const { data: row, error } = await sb
      .from("profiles")
      .select("id, username, full_name, bio, location, website, avatar_url")
      .eq("id", id)
      .maybeSingle();
    const p = tidy(row);
    if (error || !p) {
      content.innerHTML = user
        ? '<div class="empty">This member could not be found.</div>'
        : `<div class="empty">Please <a href="${signInUrl()}" style="color:var(--accent)">sign in</a> to view member profiles.</div>`;
      return;
    }

    document.title = `${displayName(p)} · Voxora`;
    const titleEl = document.querySelector(".page-title");
    if (titleEl) titleEl.textContent = displayName(p);

    const counts = await followCounts(p.id);
    let following = false;
    if (user) {
      const { data } = await sb.from("profile_follows").select("follower_id").eq("follower_id", user.id).eq("following_id", p.id).maybeSingle();
      following = !!data;
    }

    const action = user
      ? `<button class="btn ${following ? "" : "primary"} follow-toggle" type="button" id="followButton" aria-pressed="${following}">${following ? "Following ✓" : "Follow"}</button>`
      : `<a class="btn primary" href="${signInUrl()}">Sign in to follow</a>`;

    content.innerHTML = profileHeader(p, counts, action + '<a class="btn ghost" href="accounts.html">← All accounts</a>');
    setupLists(p.id);

    const button = $("followButton");
    if (!button) return;
    button.addEventListener("click", async () => {
      button.disabled = true;
      const { error } = following
        ? await sb.from("profile_follows").delete().eq("follower_id", user.id).eq("following_id", p.id)
        : await sb.from("profile_follows").insert({ follower_id: user.id, following_id: p.id });
      button.disabled = false;
      if (error) {
        toast("That didn't work. Please try again.", true);
        return;
      }
      following = !following;
      counts.followers += following ? 1 : -1;
      $("followerCount").textContent = counts.followers;
      button.textContent = following ? "Following ✓" : "Follow";
      button.classList.toggle("primary", !following);
      button.setAttribute("aria-pressed", String(following));
    });
    // Unfollow hint on hover
    button.addEventListener("mouseenter", () => { if (following) button.textContent = "Unfollow"; });
    button.addEventListener("mouseleave", () => { if (following) button.textContent = "Following ✓"; });
  }

  // =================================================================
  // ACCOUNTS SEARCH (accounts.html)
  // =================================================================
  async function accountsPage() {
    content.innerHTML = `
      <div class="section-head accounts-head">
        <input class="search" id="accountSearch" type="search" placeholder="Search by name or username..." aria-label="Search accounts" autocomplete="off">
        <span class="tag" id="accountCount">Loading...</span>
      </div>
      <div class="grid three" id="accountGrid"></div>`;

    const grid = $("accountGrid");
    const countTag = $("accountCount");
    let timer = null;

    async function search(term) {
      grid.innerHTML = '<div class="empty">Searching...</div>';
      let query = sb.from("profiles").select("id, username, full_name, bio, avatar_url").order("username", { ascending: true }).limit(60);
      if (user) query = query.neq("id", user.id);
      const clean = term.trim().replace(/[,%()*]/g, " ").trim();
      if (clean) query = query.or(`username.ilike.%${clean}%,full_name.ilike.%${clean}%`);
      const { data: rows, error } = await query;
      const data = (rows || []).map(tidy);

      if (error) {
        grid.innerHTML = user
          ? '<div class="empty">Accounts could not be loaded. Please try again.</div>'
          : `<div class="empty">Please <a href="${signInUrl()}" style="color:var(--accent)">sign in</a> to browse members.</div>`;
        countTag.textContent = "0 members";
        return;
      }

      // Follower counts (uses the profile_follower_counts view if your database has it)
      const counts = {};
      if (data.length) {
        const { data: rows } = await sb.from("profile_follower_counts").select("profile_id, follower_count").in("profile_id", data.map((p) => p.id));
        (rows || []).forEach((r) => { counts[r.profile_id] = Number(r.follower_count); });
      }

      countTag.textContent = `${data.length} member${data.length === 1 ? "" : "s"}`;
      grid.innerHTML = data.length
        ? data.map((p) => `
            <a class="card account-card" href="member.html?id=${encodeURIComponent(p.id)}">
              ${avatarHTML(p, "avatar-large avatar-initial")}
              <h3>${esc(displayName(p))}</h3>
              ${p.username ? `<p class="profile-handle">@${esc(p.username)}</p>` : ""}
              <p class="account-bio">${esc(p.bio || "Voxora member")}</p>
              ${counts[p.id] !== undefined ? `<span class="tag">${counts[p.id]} follower${counts[p.id] === 1 ? "" : "s"}</span>` : ""}
              <span class="btn small view-btn">View profile →</span>
            </a>`).join("")
        : '<div class="empty">No members match your search.</div>';
    }

    $("accountSearch").addEventListener("input", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => search(event.target.value), 300);
    });
    search("");
  }

  if (page === "profile") await myProfilePage();
  if (page === "member") await memberPage();
  if (page === "accounts") await accountsPage();
})();

// Voxora · signin.js — sign in, create an account, reset a password
(async () => {
  const { sb, user, profile } = await window.VoxoraApp.ready;
  const { esc, displayName, toast } = window.VoxoraApp;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  // Only allow going back to a page on this site (e.g. "debates.html" or "member.html?id=...")
  function nextPage() {
    const next = params.get("next") || "profile.html";
    return /^[a-z0-9-]+\.html(\?[^\s]*)?$/i.test(next) ? next : "profile.html";
  }

  const panels = { form: $("authCard"), done: $("signedInCard"), reset: $("resetCard") };
  function show(name) {
    Object.entries(panels).forEach(([key, el]) => { if (el) el.hidden = key !== name; });
  }

  if (!sb) {
    $("authMessage").textContent = "Accounts aren't connected yet: add your Supabase URL and key to config.js.";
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
  document.querySelectorAll("[data-mode]").forEach((tab) => tab.addEventListener("click", () => setMode(tab.dataset.mode)));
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
        if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new Error("Username must be 3–24 letters, numbers or underscores.");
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
          $("authMessage").textContent = "Account created! Check your email to confirm your address, then sign in here.";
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
      $("authMessage").textContent = "Type your email address above first, then click “Forgot password?” again.";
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
  void esc;
})();

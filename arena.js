// Voxora · arena.js — 1v1 debate rooms
//   • create a room (you become the host) or join one with a code
//   • timed turns: For opens, Against replies, alternating for the chosen rounds
//   • only the current speaker can post, and only while their clock runs
//   • when the last turn ends, the debate is scored automatically and a winner is shown
//   • the host can pause/resume the clock and delete the room at any time
// Needs the two Supabase scripts: supabase-1v1-rooms.sql, then supabase-arena-turns.sql

(async () => {
  const { sb, user } = await window.VoxoraApp.ready;
  const { esc, toast, signInUrl, store } = window.VoxoraApp;
  const $ = (id) => document.getElementById(id);

  const roomList = $("roomList");
  const myRooms = $("myRooms");
  const myRoomsSection = $("myRoomsSection");
  const activeRoom = $("activeRoom");

  if (!sb) {
    roomList.innerHTML = '<div class="empty">1v1 rooms aren\'t connected yet: add your Supabase URL and key to config.js.</div>';
    return;
  }

  const TURN_PRESETS = [60, 120, 180, 300, 600]; // seconds per turn
  const ROUND_PRESETS = [1, 2, 3, 4, 5, 6];      // turns per side
  const STATE_FIELDS = ["status", "debate_started", "turn", "rounds", "timer_duration", "timer_remaining", "timer_started_at", "result"];
  const LIST_FIELDS = "id, code, topic, status, created_by, created_at, result, room_members(user_id, side, profiles(username))";

  let current = null;    // the room you have open
  let channel = null;    // live updates for that room
  let tick = null;       // clock refresh
  let clockOffset = 0;   // server time minus this device's time (ms)
  let alarmTurn = null;  // the turn we've already beeped for
  let advancing = false; // waiting for the server to move to the next turn

  // ---------- SMALL HELPERS ----------
  const errText = (e) => esc(e?.message || String(e));
  const makeCode = () => "VX-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  const minutesLabel = (s) => (s % 60 === 0 ? `${s / 60} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min`);
  const formatTime = (sec) => {
    const s = Math.max(0, Math.ceil(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  async function syncClock() {
    const before = Date.now();
    const { data, error } = await sb.rpc("server_now");
    if (error || !data) return;
    clockOffset = new Date(data).getTime() - (before + Date.now()) / 2;
  }
  const now = () => Date.now() + clockOffset;

  function secondsLeft(room) {
    const base = room.timer_remaining == null ? Number(room.timer_duration) : Number(room.timer_remaining);
    if (!room.timer_started_at) return base;
    return base - (now() - new Date(room.timer_started_at).getTime()) / 1000;
  }

  // Whose turn is it? For speaks on turns 0, 2, 4…; Against on 1, 3, 5…
  const sideForTurn = (turn) => (turn % 2 === 0 ? "For" : "Against");
  const memberOnSide = (room, side) => (room.room_members || []).find((m) => m.side === side);
  const nameOf = (m) => (m ? (m.user_id === user?.id ? "You" : m.profiles?.username || "Debater") : "Waiting…");

  // Short beep alarm (no sound files needed)
  function beep(times = 3) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < times; i++) {
        const t = i * 0.35;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        osc.connect(gain);
        gain.connect(ctx.destination);
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.25);
        osc.start(ctx.currentTime + t);
        osc.stop(ctx.currentTime + t + 0.3);
      }
      setTimeout(() => ctx.close(), 1500);
    } catch {}
  }

  // Delete buttons need two taps, so a room is never deleted by accident
  function armDelete(button, onConfirm) {
    if (!button) return;
    const label = button.textContent;
    let armed = false;
    let timer = null;
    button.onclick = (event) => {
      event.stopPropagation();
      if (!armed) {
        armed = true;
        button.textContent = "Tap again to delete";
        button.classList.add("armed");
        timer = setTimeout(() => {
          armed = false;
          button.textContent = label;
          button.classList.remove("armed");
        }, 4000);
        return;
      }
      clearTimeout(timer);
      button.disabled = true;
      onConfirm();
    };
  }

  // ---------- ROOM LISTS ----------
  function resultLine(room) {
    const res = room.result;
    if (!res) return "";
    if (res.draw) return "Draw";
    const winner = (room.room_members || []).find((m) => m.user_id === res.winner);
    if (!winner) return "Finished";
    return winner.user_id === user?.id ? "You won" : `${winner.profiles?.username || "Debater"} won`;
  }

  function roomCard(room) {
    const members = room.room_members || [];
    const isHost = user && room.created_by === user.id;
    const isMember = user && members.some((m) => m.user_id === user.id);
    const finished = room.status === "closed";
    const tag = finished
      ? `<span class="tag blue">${esc(resultLine(room) || "Finished")}</span>`
      : `<span class="tag ${room.status === "live" ? "coral" : ""}">${room.status === "live" ? "Live" : "Waiting"}</span>`;
    const seats = ["For", "Against"].map((side) => {
      const m = members.find((x) => x.side === side);
      return `<div class="seat ${m ? "filled" : ""} seat-${side.toLowerCase()}">${esc(m ? m.profiles?.username || "Debater" : "Open seat")}<br><small>${side}</small></div>`;
    }).join("");
    return `
      <div class="room" data-room="${esc(room.id)}" data-code="${esc(room.code)}">
        <div class="room-top"><b>${esc(room.topic)}</b>${tag}</div>
        <div class="seat-row">${seats}</div>
        <div class="room-top">
          <span class="muted">Code: ${esc(room.code)}${isHost ? " · you're the host" : ""}</span>
          <span class="actions">
            ${isHost ? '<button class="btn small ghost danger" type="button" data-delete>Delete</button>' : ""}
            <button class="btn small" type="button" data-open>${finished ? "See result" : isMember ? "Open room" : "Join room"}</button>
          </span>
        </div>
      </div>`;
  }

  function bindCards(container) {
    container.querySelectorAll("[data-room]").forEach((card) => {
      card.querySelector("[data-open]").onclick = () => joinRoom(card.dataset.code);
      armDelete(card.querySelector("[data-delete]"), () => deleteRoom(card.dataset.room));
    });
  }

  async function loadOpenRooms() {
    const { data, error } = await sb
      .from("debate_rooms")
      .select(LIST_FIELDS)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      roomList.innerHTML = '<div class="empty">Rooms could not be loaded. Please refresh the page.</div>';
      return;
    }
    roomList.innerHTML = data.length
      ? data.map(roomCard).join("")
      : '<div class="empty">No open rooms right now. Create the first one.</div>';
    bindCards(roomList);
  }

  async function loadMyRooms() {
    if (!user) {
      myRoomsSection.hidden = true;
      return;
    }
    const { data: seats } = await sb.from("room_members").select("room_id").eq("user_id", user.id);
    const ids = (seats || []).map((s) => s.room_id);
    if (!ids.length) {
      myRoomsSection.hidden = true;
      return;
    }
    const { data } = await sb
      .from("debate_rooms")
      .select(LIST_FIELDS)
      .in("id", ids)
      .order("created_at", { ascending: false })
      .limit(20);
    myRoomsSection.hidden = !data?.length;
    myRooms.innerHTML = (data || []).map(roomCard).join("");
    bindCards(myRooms);
  }

  const refreshLists = () => Promise.all([loadOpenRooms(), loadMyRooms()]);

  // ---------- CREATE / JOIN ----------
  async function createRoom() {
    const topic = $("roomTopic").value.trim();
    if (topic.length < 3) {
      toast("Add a debate motion first.", true);
      $("roomTopic").focus();
      return;
    }
    if (!user) {
      location.href = signInUrl();
      return;
    }
    const button = $("createRoom");
    button.disabled = true;
    try {
      const settings = {
        topic,
        timer_duration: Number($("roomTimer").value) || 180,
        rounds: Number($("roomRounds").value) || 3,
      };
      let room = null;
      for (let i = 0; i < 3 && !room; i++) {
        const { data, error } = await sb.from("debate_rooms").insert({ ...settings, code: makeCode() }).select("id, code").single();
        if (error && error.code !== "23505") throw error; // 23505 = code already taken, try another
        room = data;
      }
      if (!room) throw new Error("Couldn't create a room code. Try again.");
      const { error: joinError } = await sb.rpc("join_debate_room", { p_code: room.code, p_side: $("roomSide").value });
      if (joinError) throw joinError;
      $("roomTopic").value = "";
      await openRoom(room.id, true);
      refreshLists();
    } catch (error) {
      toast(errText(error), true);
    } finally {
      button.disabled = false;
    }
  }

  async function joinRoom(code) {
    code = String(code || "").trim();
    if (!code) {
      toast("Enter a room code first.", true);
      $("joinCode").focus();
      return;
    }
    if (!user) {
      location.href = signInUrl();
      return;
    }
    const { data: roomId, error } = await sb.rpc("join_debate_room", { p_code: code, p_side: "Opponent" });
    if (error) {
      toast(errText(error), true);
      return;
    }
    $("joinCode").value = "";
    await openRoom(roomId, true);
    refreshLists();
  }

  // ---------- THE OPEN ROOM ----------
  async function openRoom(id, scroll = false) {
    const { data, error } = await sb
      .from("debate_rooms")
      .select(`id, code, topic, created_by, ${STATE_FIELDS.join(", ")},
               room_members(user_id, side, profiles(username)),
               room_messages(id, user_id, content, turn, created_at, profiles(username))`)
      .eq("id", id)
      .order("created_at", { referencedTable: "room_messages", ascending: true })
      .maybeSingle();
    if (error) {
      toast(errText(error), true);
      return;
    }
    if (!data) {
      closeView();
      return;
    }
    const isNew = current?.id !== id;
    current = data;
    store.set("lastRoom", id);
    if (isNew) {
      alarmTurn = secondsLeft(data) <= 0 ? data.turn : null; // don't beep for a turn that ended before you arrived
      subscribe(id);
    }
    renderRoom();
    if (scroll) activeRoom.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Apply a new state from the server (after an action or a live update)
  function applyState(state) {
    if (!current || !state) return;
    if (state.server_now) clockOffset = new Date(state.server_now).getTime() - Date.now();
    const previousTurn = current.turn;
    const wasFinished = current.status === "closed";
    STATE_FIELDS.forEach((k) => { if (k in state) current[k] = state[k]; });
    if (!wasFinished && current.status === "closed") {
      beep(3);
      toast("The debate is over. Here's the result.");
    } else if (current.debate_started && current.turn !== previousTurn) {
      const speaker = memberOnSide(current, sideForTurn(current.turn));
      if (speaker?.user_id === user?.id) toast("Your turn. The clock is running.");
    }
    renderRoom();
  }

  function stageInfo(r) {
    const members = r.room_members || [];
    const totalTurns = 2 * r.rounds;
    if (r.status === "closed") return { key: "finished", tag: "FINISHED", tagClass: "blue" };
    if (members.length < 2) return { key: "waiting", tag: "WAITING FOR OPPONENT", tagClass: "" };
    if (!r.debate_started) return { key: "ready", tag: "READY TO START", tagClass: "blue" };
    const round = Math.min(r.rounds, Math.floor(r.turn / 2) + 1);
    return { key: "live", tag: `LIVE · ROUND ${round} OF ${r.rounds}`, tagClass: "coral", totalTurns };
  }

  function turnTrack(r) {
    const total = 2 * r.rounds;
    return `<div class="turn-track" aria-label="Turn ${Math.min(r.turn + 1, total)} of ${total}">${Array.from({ length: total }, (_, i) => {
      const state = r.status === "closed" || i < r.turn ? "done" : i === r.turn && r.debate_started ? "now" : "";
      return `<span class="turn-pip ${sideForTurn(i).toLowerCase()} ${state}" title="Turn ${i + 1}: ${sideForTurn(i)}"></span>`;
    }).join("")}</div>`;
  }

  function clockHTML(r, isHost, stage) {
    const left = secondsLeft(r);
    const running = !!r.timer_started_at;
    const speakerSide = sideForTurn(r.turn);
    const speaker = memberOnSide(r, speakerSide);
    const myTurn = speaker && speaker.user_id === user?.id;

    let heading = `${minutesLabel(Number(r.timer_duration))} per turn · ${r.rounds} round${r.rounds > 1 ? "s" : ""} each`;
    if (stage.key === "live") heading = myTurn ? "Your turn" : `${esc(nameOf(speaker))}'s turn · ${speakerSide}`;

    let controls = "";
    if (stage.key === "ready" || stage.key === "waiting") {
      if (isHost) {
        const turnOpts = [...new Set([...TURN_PRESETS, Number(r.timer_duration)])].sort((a, b) => a - b)
          .map((s) => `<option value="${s}" ${s === Number(r.timer_duration) ? "selected" : ""}>${minutesLabel(s)} per turn</option>`).join("");
        const roundOpts = ROUND_PRESETS
          .map((n) => `<option value="${n}" ${n === Number(r.rounds) ? "selected" : ""}>${n} round${n > 1 ? "s" : ""} each</option>`).join("");
        controls = `
          <label class="sr-only" for="setTurn">Time per turn</label><select id="setTurn" class="timer-select">${turnOpts}</select>
          <label class="sr-only" for="setRounds">Rounds per side</label><select id="setRounds" class="timer-select">${roundOpts}</select>
          <button class="btn primary small" type="button" data-turn="start">Start debate</button>`;
      } else {
        controls = '<p class="muted timer-note">Waiting for the host to start the debate.</p>';
      }
    } else if (stage.key === "live") {
      if (isHost) {
        controls += running
          ? '<button class="btn small" type="button" data-turn="pause">Pause</button>'
          : '<button class="btn small" type="button" data-turn="resume">Resume</button>';
      }
      if (myTurn) controls += '<button class="btn primary small" type="button" data-turn="end_turn">End my turn →</button>';
    }

    return `
      <div class="timer-box ${myTurn && stage.key === "live" ? "my-turn" : ""} side-${speakerSide.toLowerCase()}" id="timerBox">
        <div class="timer-main">
          <div class="timer-label">${heading}</div>
          <div class="timer-display" id="timerDisplay" role="timer" aria-live="off">${formatTime(stage.key === "live" ? left : Number(r.timer_duration))}</div>
          <div class="timer-bar"><span id="timerFill"></span></div>
          <div class="timer-status" id="timerStatus" aria-live="polite"></div>
        </div>
        <div class="timer-side">
          ${turnTrack(r)}
          <div class="timer-controls">${controls}</div>
        </div>
      </div>`;
  }

  function resultsHTML(r) {
    const res = r.result;
    if (!res) return "";
    const members = r.room_members || [];
    const winner = members.find((m) => m.user_id === res.winner);
    const headline = res.draw
      ? "It's a draw"
      : winner?.user_id === user?.id ? "You won this debate" : `${esc(winner?.profiles?.username || "Debater")} wins`;
    const rows = [
      ["participation", "Showing up", "+10 per turn used, −5 per missed turn"],
      ["substance", "Substance", "+1 per 10 words, up to +15 a turn"],
      ["rebuttal", "Rebuttal", "+5 a turn for answering the other side"],
      ["evidence", "Evidence", "+5 a turn for sources, data or figures"],
      ["conduct", "Conduct", "−10 for a personal insult"],
    ];
    const column = (side) => {
      const m = members.find((x) => x.side === side);
      const s = (m && res.scores?.[m.user_id]) || { total: 0 };
      const isWinner = !res.draw && m && m.user_id === res.winner;
      return `
        <div class="score-col ${side.toLowerCase()} ${isWinner ? "winner" : ""}">
          <div class="score-who"><b>${esc(nameOf(m))}</b><span>${side}${isWinner ? " · Winner" : ""}</span></div>
          <div class="score-total">${s.total ?? 0}<small> pts</small></div>
          ${rows.map(([k, label]) => `<div class="score-row"><span>${label}</span><b>${(s[k] ?? 0) > 0 ? "+" : ""}${s[k] ?? 0}</b></div>`).join("")}
        </div>`;
    };
    return `
      <div class="result-box">
        <div class="result-head"><span class="eyebrow">Debate over</span><h3>${headline}</h3></div>
        <div class="score-grid">${column("For")}${column("Against")}</div>
        <details class="score-help"><summary>How the score works</summary>
          <ul>${rows.map(([, label, help]) => `<li><b>${label}:</b> ${help}</li>`).join("")}</ul>
          <p class="muted">Scores are counted automatically from what each side posted in their own turns. Highest total wins; equal totals are a draw.</p>
        </details>
      </div>`;
  }

  function renderRoom() {
    const r = current;
    const me = user?.id;
    const members = r.room_members || [];
    const isHost = r.created_by === me;
    const isMember = members.some((m) => m.user_id === me);
    const stage = stageInfo(r);
    const speaker = memberOnSide(r, sideForTurn(r.turn));
    const myTurn = stage.key === "live" && speaker?.user_id === me;
    const canPost = myTurn && !!r.timer_started_at && secondsLeft(r) > 0;
    const draft = $("roomMessage")?.value || "";

    const seats = ["For", "Against"].map((side) => {
      const m = memberOnSide(r, side);
      const speaking = stage.key === "live" && sideForTurn(r.turn) === side;
      return `<div class="seat seat-${side.toLowerCase()} ${m ? "filled" : ""} ${speaking ? "speaking" : ""}">${esc(nameOf(m))}<br><small>${side}${speaking ? " · speaking" : ""}</small></div>`;
    }).join("");

    let lastTurn = null;
    const messages = (r.room_messages || []).map((msg) => {
      const mine = msg.user_id === me;
      const side = sideForTurn(msg.turn ?? 0);
      let divider = "";
      if (msg.turn != null && msg.turn !== lastTurn) {
        lastTurn = msg.turn;
        divider = `<div class="turn-divider">Round ${Math.floor(msg.turn / 2) + 1} · ${side}</div>`;
      }
      return `${divider}<div class="bubble ${mine ? "mine" : ""} side-${side.toLowerCase()}"><small>${esc(mine ? "You" : msg.profiles?.username || "Debater")}</small>${esc(msg.content)}</div>`;
    }).join("");

    let composer = "";
    if (stage.key === "finished") composer = "";
    else if (!isMember) composer = '<div class="notice">Only the two debaters can post in this room.</div>';
    else if (stage.key === "waiting") composer = `<div class="notice">Share the code <b>${esc(r.code)}</b> with your opponent. The debate starts when both seats are filled.</div>`;
    else if (stage.key === "ready") composer = `<div class="notice">${isHost ? "Both debaters are here. Press <b>Start debate</b> when you're ready. For speaks first." : "Both debaters are here. Waiting for the host to start. For speaks first."}</div>`;
    else if (!myTurn) composer = `<div class="notice">Waiting for ${esc(nameOf(speaker))} to make their case…</div>`;
    else composer = `
      <div class="field"><label for="roomMessage">Your argument</label><textarea id="roomMessage" maxlength="4000" placeholder="Make your point… (Ctrl + Enter to send)" ${canPost ? "" : "disabled"}></textarea></div>
      <button class="btn primary" type="button" id="sendRoomMessage" ${canPost ? "" : "disabled"}>${r.timer_started_at ? "Send argument" : "Clock paused"}</button>`;

    activeRoom.innerHTML = `
      <div class="room-top room-head">
        <div>
          <span class="tag ${stage.tagClass}">${stage.tag}</span>
          <h2 style="margin:10px 0">${esc(r.topic)}</h2>
          <p class="muted">Invite code: <b class="room-code">${esc(r.code)}</b> · ${members.length}/2 debaters${isHost ? " · you're the host" : ""}</p>
        </div>
        <div class="actions">
          ${isHost ? '<button class="btn small ghost danger" type="button" id="deleteRoom">Delete room</button>' : ""}
          <button class="btn small ghost" type="button" id="closeRoom">Close</button>
        </div>
      </div>
      ${stage.key === "finished" ? resultsHTML(r) : clockHTML(r, isHost, stage)}
      <div class="seat-row">${seats}</div>
      <div class="chat-log" id="roomChat">${messages || '<p class="muted chat-empty">No arguments yet. For opens the debate.</p>'}</div>
      ${composer}`;

    activeRoom.classList.remove("hidden");
    if ($("roomMessage")) $("roomMessage").value = draft;
    const log = $("roomChat");
    log.scrollTop = log.scrollHeight;

    // Buttons
    $("closeRoom").onclick = closeView;
    if ($("sendRoomMessage")) {
      $("sendRoomMessage").onclick = sendMessage;
      $("roomMessage").addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) sendMessage();
      });
    }
    activeRoom.querySelectorAll("[data-turn]").forEach((b) => (b.onclick = () => turnAction(b.dataset.turn)));
    if ($("setTurn")) $("setTurn").onchange = (e) => turnAction("set", Number(e.target.value), null);
    if ($("setRounds")) $("setRounds").onchange = (e) => turnAction("set", null, Number(e.target.value));
    if (isHost) armDelete($("deleteRoom"), () => deleteRoom(r.id));
    startTick();
  }

  // Clock: refreshes 4 times a second, and asks the server to move on when a turn's time is up
  function startTick() {
    clearInterval(tick);
    const update = () => {
      if (!current || !$("timerDisplay")) return;
      const r = current;
      const live = r.debate_started && r.status !== "closed";
      const left = live ? secondsLeft(r) : Number(r.timer_duration);
      const duration = Number(r.timer_duration) || 1;
      const running = live && !!r.timer_started_at;

      $("timerDisplay").textContent = formatTime(left);
      $("timerFill").style.width = `${Math.max(0, Math.min(100, (left / duration) * 100))}%`;
      const box = $("timerBox");
      box.classList.toggle("running", running && left > 0);
      box.classList.toggle("low", running && left > 0 && left <= 15);
      box.classList.toggle("done", running && left <= 0);
      $("timerStatus").textContent = !live ? "Not started" : left <= 0 ? "Time's up" : running ? "Clock running" : "Paused";

      // Lock the box the moment your time runs out
      if (running && left <= 0) {
        const send = $("sendRoomMessage");
        if (send && !send.disabled) {
          send.disabled = true;
          $("roomMessage").disabled = true;
        }
        if (alarmTurn !== r.turn) {
          alarmTurn = r.turn;
          beep(r.turn + 1 >= 2 * r.rounds ? 3 : 1);
        }
        if (!advancing) {
          advancing = true;
          sb.rpc("room_turn", { p_room: r.id, p_action: "advance" }).then(({ data, error }) => {
            if (!error && data && data.turn !== current?.turn) applyState(data);
            setTimeout(() => (advancing = false), 1000); // try again in a second if the server's clock was behind
          });
        }
      }
    };
    update();
    tick = setInterval(update, 250);
  }

  async function turnAction(action, seconds = null, rounds = null) {
    const { data, error } = await sb.rpc("room_turn", { p_room: current.id, p_action: action, p_seconds: seconds, p_rounds: rounds });
    if (error) {
      toast(errText(error), true);
      renderRoom();
      return;
    }
    applyState(data);
  }

  async function sendMessage() {
    const box = $("roomMessage");
    const content = box.value.trim();
    if (!content) {
      box.focus();
      return;
    }
    const button = $("sendRoomMessage");
    button.disabled = true;
    const { error } = await sb.rpc("post_argument", { p_room: current.id, p_content: content });
    if (error) {
      toast(errText(error), true);
      button.disabled = false;
      return;
    }
    box.value = "";
    await openRoom(current.id);
  }

  async function deleteRoom(id) {
    if (current?.id === id && channel) channel.send({ type: "broadcast", event: "room_deleted", payload: {} });
    const { data, error } = await sb.from("debate_rooms").delete().eq("id", id).select("id");
    if (error || !data?.length) {
      toast(error ? errText(error) : "Only the host can delete this room.", true);
      refreshLists();
      return;
    }
    if (current?.id === id) closeView();
    toast("Room deleted.");
    refreshLists();
  }

  function roomDeleted() {
    if (!current) return;
    closeView();
    activeRoom.innerHTML = '<div class="notice">The host deleted this room. <a class="text-link" href="arena.html">Find another room</a>.</div>';
    activeRoom.classList.remove("hidden");
    refreshLists();
  }

  function closeView() {
    clearInterval(tick);
    if (channel) sb.removeChannel(channel);
    channel = null;
    current = null;
    store.set("lastRoom", null);
    activeRoom.classList.add("hidden");
  }

  // ---------- LIVE UPDATES ----------
  function subscribe(id) {
    if (channel) sb.removeChannel(channel);
    const reload = () => current?.id === id && openRoom(id);
    channel = sb
      .channel("room-" + id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "room_messages", filter: "room_id=eq." + id }, reload)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_members", filter: "room_id=eq." + id }, reload)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "debate_rooms", filter: "id=eq." + id }, (payload) => {
        if (current?.id === id) applyState(payload.new);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "debate_rooms" }, (payload) => {
        if (payload.old?.id === id) roomDeleted();
      })
      .on("broadcast", { event: "room_deleted" }, roomDeleted)
      .subscribe();
  }

  // ---------- START ----------
  $("createRoom").onclick = createRoom;
  $("joinRoom").onclick = () => joinRoom($("joinCode").value);
  $("joinCode").addEventListener("keydown", (e) => { if (e.key === "Enter") joinRoom($("joinCode").value); });

  await syncClock();
  refreshLists();
  setInterval(loadOpenRooms, 20000);

  const lastRoom = store.get("lastRoom", null);
  if (user && lastRoom) openRoom(lastRoom);
})();

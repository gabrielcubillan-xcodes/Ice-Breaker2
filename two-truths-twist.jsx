import { useState, useEffect, useCallback, useRef } from "react";

// ─── Palette & Design System ───────────────────────────────────────────────
const C = {
  ink: "#1a1714",
  paper: "#f7f4ef",
  cream: "#ede9e1",
  warm: "#d4c9b0",
  gold: "#c8933a",
  goldLight: "#f0d98a",
  coral: "#d95f3b",
  coralLight: "#f7c5b5",
  teal: "#2e8b74",
  tealLight: "#b3e0d5",
  muted: "#7a7268",
  danger: "#b03030",
  dangerLight: "#f7d5d5",
  success: "#2e6e3e",
  successLight: "#c8ead3",
};

const avatarPalettes = [
  { bg: "#fce4c8", fg: "#7a3b10" },
  { bg: "#c8e8f5", fg: "#0e4a6e" },
  { bg: "#d5f0d8", fg: "#1a5c28" },
  { bg: "#f5d5e8", fg: "#6e1a4a" },
  { bg: "#e8dff5", fg: "#3a1a6e" },
  { bg: "#f5f0c8", fg: "#6e5c0e" },
  { bg: "#d8f0ec", fg: "#0e5c50" },
  { bg: "#f5e0d8", fg: "#6e2810" },
];

function getAvatar(name) {
  let h = 0;
  for (let c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffffffff;
  return avatarPalettes[Math.abs(h) % avatarPalettes.length];
}

function Avatar({ name, size = 36 }) {
  const av = getAvatar(name);
  const initials = name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: av.bg, color: av.fg,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.36, fontWeight: 700, flexShrink: 0,
      fontFamily: "'DM Sans', sans-serif",
    }}>{initials}</div>
  );
}

// ─── Storage Layer (shared across all players) ─────────────────────────────
const GAME_KEY = "ttt_game_state";
const PLAYERS_KEY = "ttt_players";

async function loadShared(key) {
  try {
    const r = await window.storage.get(key, true);
    return r ? JSON.parse(r.value) : null;
  } catch { return null; }
}

async function saveShared(key, val) {
  try {
    await window.storage.set(key, JSON.stringify(val), true);
  } catch { }
}

// ─── Initial state ─────────────────────────────────────────────────────────
function freshGame(mode = "classic") {
  return {
    phase: "lobby",       // lobby | submit | vote | reveal | end
    mode,
    scoring: true,
    order: [],
    currentIdx: 0,
    shuffled: [],
    twistShuffled: -1,
    votes: {},            // { playerName: choiceIdx }
    scores: {},           // { playerName: pts }
    roundHistory: [],
    explanation: "",
    startedAt: Date.now(),
  };
}

const MODE_INFO = {
  classic:  { icon: "🎯", label: "Classic",  hint: "Any statements about yourself." },
  funny:    { icon: "😂", label: "Funny",    hint: "Keep it weird or hilarious!" },
  work:     { icon: "💼", label: "Work",     hint: "Work experience only." },
};

// ─── Main App ──────────────────────────────────────────────────────────────
export default function App() {
  const [view, setView] = useState("landing"); // landing | login | admin | player
  const [role, setRole] = useState(null);       // "admin" | "player"
  const [myName, setMyName] = useState("");
  const [game, setGame] = useState(null);
  const [players, setPlayers] = useState({});   // { name: { joinedAt } }
  const [loginForm, setLoginForm] = useState({ name: "", code: "", error: "" });
  const [adminCode] = useState("ADMIN123");
  const [tick, setTick] = useState(0);
  const pollRef = useRef(null);

  // Poll shared state every 1.5s
  useEffect(() => {
    if (view === "admin" || view === "player") {
      pollRef.current = setInterval(async () => {
        const g = await loadShared(GAME_KEY);
        const p = await loadShared(PLAYERS_KEY);
        if (g) setGame(g);
        if (p) setPlayers(p);
        setTick(t => t + 1);
      }, 1500);
    }
    return () => clearInterval(pollRef.current);
  }, [view]);

  // ── Admin login ──
  async function adminLogin(code) {
    if (code !== adminCode) return "Wrong admin code. Try: ADMIN123";
    let g = await loadShared(GAME_KEY);
    let p = await loadShared(PLAYERS_KEY);
    if (!g) { g = freshGame(); await saveShared(GAME_KEY, g); }
    if (!p) { p = {}; await saveShared(PLAYERS_KEY, p); }
    setGame(g); setPlayers(p);
    setRole("admin"); setMyName("Admin");
    setView("admin");
    return null;
  }

  // ── Player login ──
  async function playerLogin(name) {
    if (!name.trim()) return "Enter your name.";
    const clean = name.trim();
    let g = await loadShared(GAME_KEY);
    if (!g || g.phase === "end") return "No active game. Ask your admin to start one.";
    if (g.phase !== "lobby") {
      // allow rejoin
    }
    let p = await loadShared(PLAYERS_KEY);
    if (!p) p = {};
    p[clean] = { joinedAt: Date.now() };
    await saveShared(PLAYERS_KEY, p);
    setGame(g); setPlayers(p);
    setRole("player"); setMyName(clean);
    setView("player");
    return null;
  }

  const refresh = useCallback(async () => {
    const g = await loadShared(GAME_KEY);
    const p = await loadShared(PLAYERS_KEY);
    if (g) setGame(g);
    if (p) setPlayers(p);
  }, []);

  // ── Admin actions ──
  async function adminUpdateGame(patch) {
    const g = await loadShared(GAME_KEY);
    const next = { ...g, ...patch };
    await saveShared(GAME_KEY, next);
    setGame(next);
  }

  async function adminKickPlayer(name) {
    const p = await loadShared(PLAYERS_KEY);
    delete p[name];
    await saveShared(PLAYERS_KEY, p);
    setPlayers({ ...p });
  }

  async function adminStartGame(mode, scoring) {
    const p = await loadShared(PLAYERS_KEY);
    const names = Object.keys(p);
    if (names.length < 3) return alert("Need at least 3 players.");
    const order = [...names].sort(() => Math.random() - 0.5);
    const scores = {};
    names.forEach(n => scores[n] = 0);
    const g = {
      ...freshGame(mode),
      phase: "submit",
      scoring,
      order,
      scores,
    };
    await saveShared(GAME_KEY, g);
    setGame(g);
  }

  async function adminReveal(explanation) {
    const g = await loadShared(GAME_KEY);
    const presenter = g.order[g.currentIdx];
    const scores = { ...g.scores };
    const voters = g.order.filter(n => n !== presenter);
    const correct = voters.filter(n => g.votes[n] === g.twistShuffled);
    if (g.scoring) {
      correct.forEach(n => { scores[n] = (scores[n] || 0) + 1; });
      if (correct.length === 0) scores[presenter] = (scores[presenter] || 0) + 2;
    }
    const history = [...(g.roundHistory || []), {
      presenter,
      shuffled: g.shuffled,
      twistShuffled: g.twistShuffled,
      votes: { ...g.votes },
      explanation,
    }];
    const nextIdx = g.currentIdx + 1;
    const phase = nextIdx >= g.order.length ? "end" : "submit";
    await adminUpdateGame({ phase, scores, roundHistory: history, currentIdx: nextIdx, explanation, votes: {}, shuffled: [], twistShuffled: -1 });
  }

  async function adminForceReveal() {
    const g = await loadShared(GAME_KEY);
    await adminUpdateGame({ phase: "reveal" });
  }

  async function adminResetLobby() {
    const g = freshGame();
    await saveShared(GAME_KEY, g);
    setGame(g);
  }

  // ── Player actions ──
  async function playerSubmitStatements(s1, s2, s3) {
    const g = await loadShared(GAME_KEY);
    const idxs = [0, 1, 2].sort(() => Math.random() - 0.5);
    const raw = [s1, s2, s3];
    const shuffled = idxs.map(i => raw[i]);
    const twistShuffled = idxs.indexOf(2);
    await adminUpdateGame({ phase: "vote", shuffled, twistShuffled });
  }

  async function playerVote(choice) {
    const g = await loadShared(GAME_KEY);
    const votes = { ...g.votes, [myName]: choice };
    await saveShared(GAME_KEY, JSON.stringify({ ...g, votes }));
    // use raw
    const next = { ...g, votes };
    await saveShared(GAME_KEY, next);
    setGame(next);
  }

  if (view === "landing") return <Landing onAdmin={() => setView("login-admin")} onPlayer={() => setView("login-player")} />;
  if (view === "login-admin") return <LoginScreen role="admin" onSubmit={adminLogin} onBack={() => setView("landing")} adminCode={adminCode} />;
  if (view === "login-player") return <LoginScreen role="player" onSubmit={playerLogin} onBack={() => setView("landing")} />;
  if (view === "admin") return <AdminView game={game} players={players} myName={myName} onStartGame={adminStartGame} onKick={adminKickPlayer} onForceReveal={adminForceReveal} onReveal={adminReveal} onReset={adminResetLobby} onRefresh={refresh} adminUpdateGame={adminUpdateGame} />;
  if (view === "player") return <PlayerView game={game} players={players} myName={myName} onSubmit={playerSubmitStatements} onVote={playerVote} onRefresh={refresh} />;
  return null;
}

// ─── Landing ───────────────────────────────────────────────────────────────
function Landing({ onAdmin, onPlayer }) {
  return (
    <div style={{ minHeight: "100vh", background: C.paper, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "2rem", fontFamily: "'DM Sans', sans-serif" }}>
      <div style={{ textAlign: "center", maxWidth: 480 }}>
        <div style={{ fontSize: 56, marginBottom: 8 }}>🎭</div>
        <h1 style={{ fontSize: 32, fontWeight: 800, color: C.ink, marginBottom: 8, letterSpacing: -1 }}>
          Two Truths & a Twist
        </h1>
        <p style={{ color: C.muted, fontSize: 16, lineHeight: 1.6, marginBottom: 40 }}>
          The online ice breaker game where two truths hide one twist. Can your group sniff out the lie?
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <button onClick={onAdmin} style={btnStyle(C.ink, C.paper, true)}>
            🔑 Admin — Create &amp; host a game
          </button>
          <button onClick={onPlayer} style={btnStyle(C.gold, "#fff")}>
            🙋 Join as a player
          </button>
        </div>
        <p style={{ marginTop: 24, fontSize: 13, color: C.warm }}>
          3–20 players · 10–20 min · Works for remote &amp; hybrid teams
        </p>
      </div>
    </div>
  );
}

// ─── Login ─────────────────────────────────────────────────────────────────
function LoginScreen({ role, onSubmit, onBack, adminCode }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  async function handle() {
    setLoading(true); setErr("");
    const error = role === "admin" ? await onSubmit(code) : await onSubmit(name);
    if (error) setErr(error);
    setLoading(false);
  }

  return (
    <div style={{ minHeight: "100vh", background: C.paper, display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem", fontFamily: "'DM Sans', sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 400 }}>
        <button onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, fontSize: 14, marginBottom: 24, padding: 0 }}>← Back</button>
        <div style={cardStyle}>
          <div style={{ textAlign: "center", marginBottom: 24 }}>
            <div style={{ fontSize: 36, marginBottom: 8 }}>{role === "admin" ? "🔑" : "🙋"}</div>
            <h2 style={{ fontSize: 22, fontWeight: 700, color: C.ink }}>{role === "admin" ? "Admin Login" : "Join Game"}</h2>
            <p style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>
              {role === "admin" ? "Enter your admin code to host." : "Enter your name to join the room."}
            </p>
          </div>
          {role === "player" && (
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle}>Your name</label>
              <input style={inputStyle} placeholder="e.g. Jamie Rivera" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === "Enter" && handle()} autoFocus />
            </div>
          )}
          {role === "admin" && (
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle}>Admin code</label>
              <input style={inputStyle} type="password" placeholder="Enter code" value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => e.key === "Enter" && handle()} autoFocus />
              <p style={{ fontSize: 12, color: C.muted, marginTop: 6 }}>Demo code: <strong>ADMIN123</strong></p>
            </div>
          )}
          {err && <div style={{ background: C.dangerLight, color: C.danger, fontSize: 13, padding: "8px 12px", borderRadius: 8, marginBottom: 12 }}>{err}</div>}
          <button onClick={handle} disabled={loading} style={btnStyle(C.ink, C.paper, true, "100%")}>
            {loading ? "Connecting…" : role === "admin" ? "Enter as Admin" : "Join Room"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Admin View ────────────────────────────────────────────────────────────
function AdminView({ game, players, onStartGame, onKick, onForceReveal, onReveal, onReset, onRefresh, adminUpdateGame }) {
  const [mode, setMode] = useState("classic");
  const [scoring, setScoring] = useState(true);
  const [explanation, setExplanation] = useState("");
  const [tab, setTab] = useState("game"); // game | scores

  if (!game) return <LoadingScreen />;

  const playerNames = Object.keys(players);
  const phase = game.phase;
  const presenter = game.order?.[game.currentIdx];

  return (
    <div style={{ minHeight: "100vh", background: C.paper, fontFamily: "'DM Sans', sans-serif" }}>
      {/* Top bar */}
      <div style={{ background: C.ink, color: C.paper, padding: "12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 20 }}>🎭</span>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Admin Panel</span>
          <PhaseBadge phase={phase} />
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onRefresh} style={smallBtn}>↻ Refresh</button>
          {phase !== "lobby" && <button onClick={onReset} style={{ ...smallBtn, color: C.coral }}>Reset</button>}
        </div>
      </div>

      <div style={{ maxWidth: 720, margin: "0 auto", padding: "20px 16px" }}>

        {/* LOBBY */}
        {phase === "lobby" && (
          <>
            <Section title="Players in lobby" count={playerNames.length}>
              {playerNames.length === 0 && <EmptyNote>No players yet. Share the URL so they can join.</EmptyNote>}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>
                {playerNames.map(n => (
                  <div key={n} style={{ ...cardStyle, padding: "10px 12px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Avatar name={n} size={28} />
                      <span style={{ fontSize: 14, fontWeight: 500, color: C.ink }}>{n}</span>
                    </div>
                    <button onClick={() => onKick(n)} style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, fontSize: 16, padding: 0 }}>×</button>
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Game settings">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 16 }}>
                {Object.entries(MODE_INFO).map(([k, v]) => (
                  <div key={k} onClick={() => setMode(k)} style={{
                    ...cardStyle, padding: "12px 10px", textAlign: "center", cursor: "pointer",
                    border: `2px solid ${mode === k ? C.gold : C.warm}`,
                    background: mode === k ? "#fef8ec" : C.paper,
                  }}>
                    <div style={{ fontSize: 22 }}>{v.icon}</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: C.ink, marginTop: 4 }}>{v.label}</div>
                    <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{v.hint}</div>
                  </div>
                ))}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontSize: 14, color: C.ink }}>
                <input type="checkbox" checked={scoring} onChange={e => setScoring(e.target.checked)} />
                Enable scoring (+1 correct guess, +2 if nobody guesses your twist)
              </label>
            </Section>

            <button onClick={() => onStartGame(mode, scoring)} disabled={playerNames.length < 3} style={btnStyle(C.gold, C.ink, false, "100%", playerNames.length < 3)}>
              🚀 Start game with {playerNames.length} player{playerNames.length !== 1 ? "s" : ""}
            </button>
            {playerNames.length < 3 && <p style={{ fontSize: 13, color: C.muted, textAlign: "center", marginTop: 8 }}>Need at least 3 players to start.</p>}
          </>
        )}

        {/* SUBMIT phase */}
        {phase === "submit" && (
          <>
            <ProgressBar order={game.order} currentIdx={game.currentIdx} scores={game.scores} />
            <div style={{ ...cardStyle, textAlign: "center", padding: "2rem" }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>{MODE_INFO[game.mode]?.icon || "🎯"}</div>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 8 }}>
                Waiting for <span style={{ color: C.gold }}>{presenter}</span> to submit
              </h2>
              <p style={{ color: C.muted, fontSize: 14 }}>{MODE_INFO[game.mode]?.hint}</p>
              <div style={{ marginTop: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <div style={{ width: 8, height: 8, borderRadius: "50%", background: C.gold, animation: "pulse 1.2s infinite" }} />
                <span style={{ fontSize: 13, color: C.muted }}>Awaiting submission…</span>
              </div>
            </div>
          </>
        )}

        {/* VOTE phase */}
        {phase === "vote" && (
          <>
            <ProgressBar order={game.order} currentIdx={game.currentIdx} scores={game.scores} />
            <Section title={`Voting — statements by ${presenter}`}>
              {game.shuffled?.map((s, i) => {
                const voteCount = Object.values(game.votes || {}).filter(v => v === i).length;
                const voters = Object.entries(game.votes || {}).filter(([, v]) => v === i).map(([n]) => n);
                return (
                  <div key={i} style={{ ...cardStyle, marginBottom: 8, padding: "12px 16px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div style={{ display: "flex", gap: 10 }}>
                        <span style={{ fontWeight: 700, color: C.gold, fontSize: 18, minWidth: 20 }}>{i + 1}</span>
                        <span style={{ fontSize: 15, color: C.ink }}>{s}</span>
                      </div>
                      <span style={{ background: C.cream, color: C.muted, fontSize: 12, padding: "3px 10px", borderRadius: 999, flexShrink: 0 }}>{voteCount}</span>
                    </div>
                    {voters.length > 0 && (
                      <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {voters.map(v => <Chip key={v}>{v}</Chip>)}
                      </div>
                    )}
                  </div>
                );
              })}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
                <span style={{ fontSize: 13, color: C.muted }}>
                  {Object.keys(game.votes || {}).length} / {(game.order?.length || 1) - 1} votes cast
                </span>
                <button onClick={onForceReveal} style={btnStyle(C.coral, "#fff", false, "auto")}>
                  Reveal now
                </button>
              </div>
            </Section>
          </>
        )}

        {/* REVEAL phase */}
        {phase === "reveal" && (
          <>
            <ProgressBar order={game.order} currentIdx={game.currentIdx} scores={game.scores} />
            <Section title={`Reveal — ${presenter}'s statements`}>
              {game.shuffled?.map((s, i) => {
                const isTwist = i === game.twistShuffled;
                const voters = Object.entries(game.votes || {}).filter(([, v]) => v === i).map(([n]) => n);
                return (
                  <div key={i} style={{
                    ...cardStyle, marginBottom: 8, padding: "12px 16px",
                    background: isTwist ? C.dangerLight : C.successLight,
                    border: `1.5px solid ${isTwist ? C.danger : C.teal}`,
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div style={{ display: "flex", gap: 10 }}>
                        <span style={{ fontWeight: 700, color: isTwist ? C.danger : C.teal, fontSize: 18, minWidth: 20 }}>{i + 1}</span>
                        <span style={{ fontSize: 15, color: C.ink }}>{s}</span>
                      </div>
                      <span style={{
                        background: isTwist ? C.danger : C.teal,
                        color: "#fff", fontSize: 11, padding: "3px 10px", borderRadius: 999, flexShrink: 0, fontWeight: 600
                      }}>{isTwist ? "TWIST" : "TRUTH"}</span>
                    </div>
                    {voters.length > 0 && (
                      <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {voters.map(v => <Chip key={v} muted={!isTwist}>{v}</Chip>)}
                      </div>
                    )}
                  </div>
                );
              })}
              <div style={{ marginTop: 16 }}>
                <label style={labelStyle}>Story / explanation from {presenter}</label>
                <textarea style={{ ...inputStyle, height: 80, resize: "vertical", fontFamily: "'DM Sans', sans-serif" }}
                  placeholder="Type the presenter's story here…"
                  value={explanation}
                  onChange={e => setExplanation(e.target.value)}
                />
              </div>
              <button onClick={() => { onReveal(explanation); setExplanation(""); }}
                style={btnStyle(C.ink, C.paper, true, "100%")}>
                {game.currentIdx >= game.order.length - 1 ? "End game & see scores" : "Next player →"}
              </button>
            </Section>
          </>
        )}

        {/* END phase */}
        {phase === "end" && <EndScreen game={game} onReset={onReset} isAdmin />}

      </div>
      <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}`}</style>
    </div>
  );
}

// ─── Player View ───────────────────────────────────────────────────────────
function PlayerView({ game, players, myName, onSubmit, onVote, onRefresh }) {
  const [s1, setS1] = useState("");
  const [s2, setS2] = useState("");
  const [s3, setS3] = useState("");
  const [submitErr, setSubmitErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [myVote, setMyVote] = useState(null);

  if (!game) return <LoadingScreen />;

  const phase = game.phase;
  const presenter = game.order?.[game.currentIdx];
  const isMyTurn = presenter === myName;
  const playerList = Object.keys(players);

  // Reset vote when round changes
  useEffect(() => { setMyVote(null); }, [game.currentIdx]);

  async function handleSubmit() {
    if (!s1.trim() || !s2.trim() || !s3.trim()) { setSubmitErr("Fill in all 3 statements."); return; }
    setSubmitting(true);
    await onSubmit(s1.trim(), s2.trim(), s3.trim());
    setS1(""); setS2(""); setS3(""); setSubmitErr("");
    setSubmitting(false);
  }

  async function handleVote(i) {
    if (isMyTurn || myVote !== null) return;
    setMyVote(i);
    await onVote(i);
  }

  return (
    <div style={{ minHeight: "100vh", background: C.paper, fontFamily: "'DM Sans', sans-serif" }}>
      {/* Top bar */}
      <div style={{ background: C.ink, color: C.paper, padding: "12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 20 }}>🎭</span>
          <Avatar name={myName} size={26} />
          <span style={{ fontWeight: 600, fontSize: 15 }}>{myName}</span>
          <PhaseBadge phase={phase} />
        </div>
        <button onClick={onRefresh} style={smallBtn}>↻</button>
      </div>

      <div style={{ maxWidth: 560, margin: "0 auto", padding: "20px 16px" }}>

        {/* LOBBY */}
        {phase === "lobby" && (
          <div style={{ ...cardStyle, textAlign: "center", padding: "2rem" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>⏳</div>
            <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 8 }}>Waiting for admin to start</h2>
            <p style={{ color: C.muted, fontSize: 14, marginBottom: 20 }}>You're in the lobby. The admin will start the game when everyone's ready.</p>
            <p style={{ fontSize: 13, color: C.muted }}>{playerList.length} player{playerList.length !== 1 ? "s" : ""} joined</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12, justifyContent: "center" }}>
              {playerList.map(n => <Chip key={n}>{n}</Chip>)}
            </div>
          </div>
        )}

        {/* SUBMIT — my turn */}
        {phase === "submit" && isMyTurn && (
          <>
            <div style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 4 }}>Your turn, {myName}!</h2>
              <p style={{ color: C.muted, fontSize: 14 }}>{MODE_INFO[game.mode]?.hint} Enter 2 truths and 1 twist.</p>
            </div>
            <div style={cardStyle}>
              {[["s1", "Truth #1", s1, setS1], ["s2", "Truth #2", s2, setS2], ["s3", "The Twist (your lie)", s3, setS3]].map(([id, label, val, set]) => (
                <div key={id} style={{ marginBottom: 14 }}>
                  <label style={labelStyle}>{label}</label>
                  <input style={{ ...inputStyle, borderLeft: id === "s3" ? `3px solid ${C.coral}` : `3px solid ${C.teal}` }}
                    placeholder={id === "s3" ? "The lie or exaggeration…" : "Something true about you…"}
                    value={val} onChange={e => set(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && id === "s3" && handleSubmit()}
                  />
                </div>
              ))}
              {submitErr && <div style={{ color: C.danger, fontSize: 13, marginBottom: 10 }}>{submitErr}</div>}
              <button onClick={handleSubmit} disabled={submitting} style={btnStyle(C.ink, C.paper, true, "100%")}>
                {submitting ? "Submitting…" : "Submit & start voting"}
              </button>
            </div>
          </>
        )}

        {/* SUBMIT — not my turn */}
        {phase === "submit" && !isMyTurn && (
          <div style={{ ...cardStyle, textAlign: "center", padding: "2rem" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>✍️</div>
            <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 8 }}>
              <span style={{ color: C.gold }}>{presenter}</span> is writing their statements
            </h2>
            <p style={{ color: C.muted, fontSize: 14 }}>Hang tight — voting opens shortly.</p>
          </div>
        )}

        {/* VOTE — it's someone else's turn, I vote */}
        {phase === "vote" && !isMyTurn && (
          <>
            <div style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 4 }}>Which is the twist?</h2>
              <p style={{ color: C.muted, fontSize: 14 }}>These are <strong>{presenter}</strong>'s statements. Pick the lie.</p>
            </div>
            {game.shuffled?.map((s, i) => (
              <div key={i} onClick={() => handleVote(i)} style={{
                ...cardStyle, marginBottom: 8, padding: "14px 16px", cursor: myVote !== null ? "default" : "pointer",
                border: myVote === i ? `2px solid ${C.gold}` : `1.5px solid ${C.warm}`,
                background: myVote === i ? "#fef8ec" : C.paper,
                transition: "all 0.15s",
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: "50%",
                    background: myVote === i ? C.gold : C.cream,
                    color: myVote === i ? "#fff" : C.ink,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontWeight: 700, fontSize: 14, flexShrink: 0,
                  }}>{i + 1}</div>
                  <span style={{ fontSize: 15, color: C.ink }}>{s}</span>
                  {myVote === i && <span style={{ marginLeft: "auto", fontSize: 18 }}>✓</span>}
                </div>
              </div>
            ))}
            {myVote !== null && (
              <div style={{ ...cardStyle, background: C.cream, textAlign: "center", padding: "1rem", marginTop: 8 }}>
                <p style={{ color: C.muted, fontSize: 14 }}>Vote locked in! Waiting for others…</p>
              </div>
            )}
          </>
        )}

        {/* VOTE — my turn, I'm the presenter */}
        {phase === "vote" && isMyTurn && (
          <div style={{ ...cardStyle, textAlign: "center", padding: "2rem" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>🤫</div>
            <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 8 }}>The group is voting</h2>
            <p style={{ color: C.muted, fontSize: 14 }}>Stay quiet — they're trying to spot your twist!</p>
            <p style={{ marginTop: 16, fontSize: 13, color: C.muted }}>
              {Object.keys(game.votes || {}).length} of {(game.order?.length || 1) - 1} votes cast
            </p>
          </div>
        )}

        {/* REVEAL */}
        {phase === "reveal" && (
          <>
            <div style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginBottom: 4 }}>The Reveal!</h2>
              <p style={{ color: C.muted, fontSize: 14 }}>{presenter}'s twist was…</p>
            </div>
            {game.shuffled?.map((s, i) => {
              const isTwist = i === game.twistShuffled;
              return (
                <div key={i} style={{
                  ...cardStyle, marginBottom: 8, padding: "12px 16px",
                  background: isTwist ? C.dangerLight : C.successLight,
                  border: `1.5px solid ${isTwist ? C.danger : C.teal}`,
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ display: "flex", gap: 10 }}>
                      <span style={{ fontWeight: 700, color: isTwist ? C.danger : C.teal, fontSize: 18, minWidth: 20 }}>{i + 1}</span>
                      <span style={{ fontSize: 15, color: C.ink }}>{s}</span>
                    </div>
                    <span style={{
                      background: isTwist ? C.danger : C.teal,
                      color: "#fff", fontSize: 11, padding: "3px 10px", borderRadius: 999, fontWeight: 600
                    }}>{isTwist ? "TWIST" : "TRUTH"}</span>
                  </div>
                  {isTwist && game.votes?.[myName] === i && (
                    <div style={{ marginTop: 8, fontSize: 13, color: C.success, fontWeight: 600 }}>✓ You got it right! +1 point</div>
                  )}
                </div>
              );
            })}
            {game.explanation && (
              <div style={{ ...cardStyle, background: C.cream, padding: "12px 16px", marginTop: 8 }}>
                <p style={{ fontSize: 13, color: C.muted, marginBottom: 4, fontWeight: 600 }}>Story:</p>
                <p style={{ fontSize: 15, color: C.ink }}>{game.explanation}</p>
              </div>
            )}
            <div style={{ ...cardStyle, marginTop: 12 }}>
              <p style={{ fontSize: 14, fontWeight: 600, color: C.ink, marginBottom: 8 }}>Scores so far</p>
              {Object.entries(game.scores || {}).sort(([, a], [, b]) => b - a).map(([n, pts]) => (
                <div key={n} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: `0.5px solid ${C.cream}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Avatar name={n} size={24} />
                    <span style={{ fontSize: 14, color: C.ink, fontWeight: n === myName ? 700 : 400 }}>{n}</span>
                  </div>
                  <span style={{ fontSize: 14, color: C.muted }}>{pts} pt{pts !== 1 ? "s" : ""}</span>
                </div>
              ))}
            </div>
            <p style={{ textAlign: "center", fontSize: 13, color: C.muted, marginTop: 12 }}>Waiting for admin to continue…</p>
          </>
        )}

        {/* END */}
        {phase === "end" && <EndScreen game={game} myName={myName} />}

      </div>
    </div>
  );
}

// ─── End Screen ────────────────────────────────────────────────────────────
function EndScreen({ game, isAdmin, onReset, myName }) {
  const sorted = Object.entries(game.scores || {}).sort(([, a], [, b]) => b - a);
  const winner = sorted[0];
  return (
    <div>
      <div style={{ textAlign: "center", marginBottom: 20, padding: "2rem", background: "#fef8ec", borderRadius: 16, border: `1.5px solid ${C.gold}` }}>
        <div style={{ fontSize: 52, marginBottom: 8 }}>🏆</div>
        <h2 style={{ fontSize: 24, fontWeight: 800, color: C.ink }}>{winner?.[0]}</h2>
        <p style={{ color: C.muted, fontSize: 15 }}>wins with {winner?.[1]} point{winner?.[1] !== 1 ? "s" : ""}!</p>
      </div>
      <div style={cardStyle}>
        <p style={{ fontSize: 14, fontWeight: 600, color: C.ink, marginBottom: 12 }}>Final scoreboard</p>
        {sorted.map(([n, pts], rank) => (
          <div key={n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `0.5px solid ${C.cream}` }}>
            <span style={{ fontWeight: 700, color: rank === 0 ? C.gold : C.muted, minWidth: 24 }}>#{rank + 1}</span>
            <Avatar name={n} size={28} />
            <span style={{ flex: 1, fontSize: 15, color: C.ink, fontWeight: n === myName ? 700 : 400 }}>{n}</span>
            <span style={{ fontSize: 15, fontWeight: 600, color: C.muted }}>{pts} pt{pts !== 1 ? "s" : ""}</span>
          </div>
        ))}
      </div>
      {isAdmin && (
        <button onClick={onReset} style={{ ...btnStyle(C.ink, C.paper, true, "100%"), marginTop: 16 }}>
          Back to lobby
        </button>
      )}
      {!isAdmin && <p style={{ textAlign: "center", fontSize: 14, color: C.muted, marginTop: 16 }}>Thanks for playing! 🎉</p>}
    </div>
  );
}

// ─── Shared components ─────────────────────────────────────────────────────
function Section({ title, count, children }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: C.ink }}>{title}</h3>
        {count !== undefined && <span style={{ background: C.cream, color: C.muted, fontSize: 12, padding: "2px 8px", borderRadius: 999 }}>{count}</span>}
      </div>
      {children}
    </div>
  );
}

function ProgressBar({ order = [], currentIdx, scores = {} }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
        {order.map((n, i) => (
          <div key={n} title={n} style={{
            flex: 1, height: 6, borderRadius: 3,
            background: i < currentIdx ? C.teal : i === currentIdx ? C.gold : C.cream,
            transition: "background 0.3s",
          }} />
        ))}
      </div>
      <p style={{ fontSize: 12, color: C.muted }}>Round {Math.min(currentIdx + 1, order.length)} of {order.length}</p>
    </div>
  );
}

function PhaseBadge({ phase }) {
  const map = { lobby: ["Lobby", C.warm], submit: ["Submit", C.goldLight], vote: ["Voting", C.tealLight], reveal: ["Reveal", C.coralLight], end: ["Ended", C.cream] };
  const [label, bg] = map[phase] || ["—", C.cream];
  return (
    <span style={{ background: bg, color: C.ink, fontSize: 11, fontWeight: 600, padding: "3px 8px", borderRadius: 999 }}>{label}</span>
  );
}

function Chip({ children, muted }) {
  return (
    <span style={{ background: muted ? C.cream : C.goldLight, color: C.ink, fontSize: 12, padding: "3px 10px", borderRadius: 999 }}>{children}</span>
  );
}

function EmptyNote({ children }) {
  return <p style={{ fontSize: 14, color: C.muted, padding: "1rem 0" }}>{children}</p>;
}

function LoadingScreen() {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'DM Sans', sans-serif", color: C.muted }}>
      Loading…
    </div>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────
const cardStyle = {
  background: "#fff",
  border: `1.5px solid ${C.warm}`,
  borderRadius: 14,
  padding: "16px 18px",
  marginBottom: 12,
};

const labelStyle = {
  display: "block",
  fontSize: 13,
  fontWeight: 600,
  color: C.muted,
  marginBottom: 6,
};

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  fontSize: 15,
  fontFamily: "'DM Sans', sans-serif",
  border: `1.5px solid ${C.warm}`,
  borderRadius: 10,
  background: C.paper,
  color: C.ink,
  outline: "none",
  boxSizing: "border-box",
};

function btnStyle(bg, color, dark, width = "auto", disabled = false) {
  return {
    background: disabled ? C.warm : bg,
    color: disabled ? C.muted : color,
    border: "none",
    borderRadius: 10,
    padding: "12px 24px",
    fontSize: 15,
    fontWeight: 700,
    fontFamily: "'DM Sans', sans-serif",
    cursor: disabled ? "not-allowed" : "pointer",
    width,
    opacity: disabled ? 0.7 : 1,
    transition: "opacity 0.15s",
  };
}

const smallBtn = {
  background: "rgba(255,255,255,0.12)",
  border: "1px solid rgba(255,255,255,0.2)",
  color: "#fff",
  borderRadius: 8,
  padding: "6px 12px",
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "'DM Sans', sans-serif",
};

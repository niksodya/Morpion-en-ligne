// Morpion en ligne — serveur autonome (Node + WebSocket)
// Comptes, lobby, classement, historique + parties privées par code (invités OK).
// Persistance : Supabase si SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY sont
// définies (comptes/sessions/classement/historique durables), sinon fichier
// JSON local (data/db.json). Voir README + supabase-schema.sql.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// ---------- Persistance : Supabase ou JSON local ----------
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const USE_SUPABASE = !!(SUPABASE_URL && SUPABASE_KEY);
let db = { users: {}, sessions: {} }; // users: clé nom minuscule -> {name,salt,hash,wins,losses,played,history[],createdAt,lastSeen}
let supabaseOk = false;

async function sb(pathname, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathname}`, {
    ...options,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
function sbFire(label, promise) {
  promise.catch(e => console.error(`⚠️ Supabase (${label}) :`, e.message));
}
function persistUser(key) {
  if (!USE_SUPABASE) return saveDb();
  const u = db.users[key]; if (!u) return;
  sbFire('users', sb('users', { method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ name: key, display_name: u.name, salt: u.salt, hash: u.hash,
      wins: u.wins, losses: u.losses, played: u.played,
      created_at: u.createdAt, last_seen: u.lastSeen }) }));
}
function persistSession(tokenHash, sess) {
  if (!USE_SUPABASE) return saveDb();
  sbFire('sessions', sb('sessions', { method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ token_hash: tokenHash, user_name: sess.userKey }) }));
}
function deleteSession(tokenHash) {
  if (!USE_SUPABASE) return saveDb();
  sbFire('sessions delete', sb(`sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, { method: 'DELETE' }));
}
function persistHistory(key, entry) {
  if (!USE_SUPABASE) return; // en local, l'historique est dans db.json via saveDb()
  sbFire('history', sb('history', { method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ user_name: key, opponent: entry.opponent, result: entry.result,
      manche: entry.manche, code: entry.code, created_at: entry.date }) }));
}
async function loadSupabase() {
  const [users, sessions, history] = await Promise.all([
    sb('users?select=*'), sb('sessions?select=*'),
    sb('history?select=*&order=created_at.asc&limit=10000')
  ]);
  for (const r of users) db.users[r.name] = { name: r.display_name, salt: r.salt, hash: r.hash,
    wins: r.wins, losses: r.losses, played: r.played, history: [],
    createdAt: r.created_at, lastSeen: r.last_seen };
  for (const r of sessions) if (db.users[r.user_name])
    db.sessions[r.token_hash] = { userKey: r.user_name, createdAt: Date.parse(r.created_at) || Date.now() };
  for (const r of history) if (db.users[r.user_name])
    db.users[r.user_name].history.push({ opponent: r.opponent, result: r.result,
      manche: r.manche, code: r.code, date: r.created_at });
  for (const u of Object.values(db.users)) if (u.history.length > 200) u.history = u.history.slice(-200);
  supabaseOk = true;
  console.log(`✅ Supabase connecté : ${users.length} compte(s) chargé(s).`);
}

let saveTimer = null;
function saveDb() {
  if (USE_SUPABASE) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(DB_FILE, JSON.stringify(db)); }
    catch (e) { console.error('Sauvegarde DB impossible:', e.message); }
  }, 100);
}
if (!USE_SUPABASE) {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch {}
  db.users ||= {}; db.sessions ||= {};
  console.log('ℹ️ Mode local JSON (data/db.json). Définis SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY pour Supabase.');
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function hashPassword(password, salt) { return crypto.scryptSync(password, salt, 64).toString('hex'); }
function validName(n) { return /^[A-Za-zÀ-ÖØ-öø-ÿ0-9_ .-]{2,24}$/.test(n); }

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(USE_SUPABASE ? (supabaseOk ? 'ok supabase' : 'ok supabase-error') : 'ok local'); }
  const file = path.join(PUBLIC, path.normalize(urlPath).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('403'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
const rooms = new Map();
const online = new Map();      // clé utilisateur -> Set de connexions (me)
const challenges = new Map();  // id -> {from,to,expires}
let nextId = 1, nextChallenge = 1;

function makeCode(map) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''); }
  while (map.has(code));
  return code;
}
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj) { room.players.forEach(p => send(p.ws, obj)); room.spectators.forEach(s => send(s.ws, obj)); }

// ---------- Lobby / classement / historique ----------
function userStatus(key) {
  const conns = online.get(key);
  if (!conns || !conns.size) return 'offline';
  for (const me of conns) if (me.room && me.symbol && !me.room.winner && me.room.players.length === 2) return 'playing';
  return 'online';
}
function lobbyPayload(forKey) {
  const players = Object.entries(db.users).map(([key, u]) => ({
    name: u.name, status: userStatus(key), wins: u.wins, losses: u.losses, played: u.played, me: key === forKey
  })).sort((a, b) => ({ online: 0, playing: 1, offline: 2 }[a.status] - { online: 0, playing: 1, offline: 2 }[b.status]) || a.name.localeCompare(b.name));
  const leaderboard = Object.values(db.users)
    .map(u => ({ name: u.name, wins: u.wins, losses: u.losses, played: u.played }))
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.played - a.played).slice(0, 50);
  const meUser = forKey ? db.users[forKey] : null;
  return { type: 'lobby', players, leaderboard, history: meUser ? meUser.history.slice(-30).reverse() : [] };
}
function pushLobby() {
  for (const conns of online.values()) for (const me of conns) send(me.ws, lobbyPayload(me.userKey));
}
function recordResult(room, winnerSymbol) {
  if (room.recordedManche === room.manche) return;
  room.recordedManche = room.manche;
  const winner = room.players.find(p => p.symbol === winnerSymbol);
  const loser = room.players.find(p => p.symbol !== winnerSymbol);
  if (!winner || !loser) return;
  const now = new Date().toISOString();
  for (const [player, opponent, result] of [[winner, loser, 'win'], [loser, winner, 'loss']]) {
    if (!player.userKey || !db.users[player.userKey]) continue;
    const u = db.users[player.userKey];
    u.played++; if (result === 'win') u.wins++; else u.losses++;
    const entry = { opponent: opponent.name, result, manche: room.manche, code: room.code, date: now };
    u.history.push(entry);
    if (u.history.length > 200) u.history = u.history.slice(-200);
    persistUser(player.userKey); persistHistory(player.userKey, entry);
  }
  saveDb(); pushLobby();
}

// ---------- Parties ----------
function roomState(room) {
  return {
    type: 'state', code: room.code,
    players: room.players.map(p => ({ name: p.name, symbol: p.symbol, connected: !!p.ws })),
    board: [...room.board.entries()].map(([k, v]) => { const [x, y] = k.split(',').map(Number); return { x, y, s: v }; }),
    turn: room.turn, winner: room.winner, winLine: room.winLine, manche: room.manche,
    score: room.score, startedAt: room.startedAt, endedAt: room.endedAt, endText: room.endText, moveDeadline: room.moveDeadline,
    chat: room.chat.slice(-50)
  };
}
function pushState(room) { broadcast(room, roomState(room)); }

function checkWin(board, x, y, s) {
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (const [dx, dy] of dirs) {
    const line = [{ x, y }];
    for (const sign of [1, -1]) {
      let i = 1;
      while (board.get(`${x + dx * i * sign},${y + dy * i * sign}`) === s) { line.push({ x: x + dx * i * sign, y: y + dy * i * sign }); i++; }
    }
    if (line.length >= 5) return line;
  }
  return null;
}
function newRoom(code) {
  const room = { code, players: [], spectators: [], board: new Map(), turn: 'X', winner: null, winLine: null,
    manche: 1, score: { X: 0, O: 0 }, chat: [], startedAt: null, endedAt: null, endText: null, moveDeadline: null, timer: null, recordedManche: 0 };
  rooms.set(code, room);
  return room;
}
function startMoveTimer(room) {
  clearTimeout(room.timer);
  if (room.winner || room.players.length < 2) { room.moveDeadline = null; return; }
  room.moveDeadline = Date.now() + 60000;
  room.timer = setTimeout(() => {
    if (room.winner) return;
    const cells = [...room.board.keys()];
    let x = 0, y = 0, tries = 0;
    if (cells.length) { const [lx, ly] = cells[cells.length - 1].split(',').map(Number); x = lx; y = ly; }
    while (room.board.has(`${x},${y}`) && tries++ < 500) { x += Math.floor(Math.random() * 5) - 2; y += Math.floor(Math.random() * 5) - 2; }
    playMove(room, room.turn, x, y, true);
  }, 60000);
}
function finishManche(room, winnerSymbol, text) {
  room.winner = winnerSymbol; room.score[winnerSymbol]++;
  room.endedAt = Date.now(); room.endText = text;
  clearTimeout(room.timer); room.moveDeadline = null;
  broadcast(room, { type: 'chat', name: 'Système', text });
  recordResult(room, winnerSymbol);
  pushState(room);
}
function playMove(room, symbol, x, y, auto) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 10000 || Math.abs(y) > 10000) return false;
  if (room.winner || room.turn !== symbol || room.board.has(`${x},${y}`) || room.players.length < 2) return false;
  room.board.set(`${x},${y}`, symbol);
  const line = checkWin(room.board, x, y, symbol);
  if (line) {
    room.winLine = line;
    const winnerPlayer = room.players.find(p => p.symbol === symbol);
    finishManche(room, symbol, `🏆 ${winnerPlayer.name} gagne la manche ${room.manche} !`);
  } else {
    room.turn = symbol === 'X' ? 'O' : 'X';
    startMoveTimer(room);
    pushState(room);
  }
  return true;
}

// ---------- Connexions ----------
wss.on('connection', (ws) => {
  const me = { id: nextId++, ws, name: null, userKey: null, room: null, symbol: null };

  function setOnline() {
    if (!me.userKey) return;
    if (!online.has(me.userKey)) online.set(me.userKey, new Set());
    online.get(me.userKey).add(me);
  }
  function authSuccess(userKey) {
    me.userKey = userKey; me.name = db.users[userKey].name;
    db.users[userKey].lastSeen = new Date().toISOString(); persistUser(userKey);
    const token = crypto.randomBytes(32).toString('hex');
    db.sessions[sha(token)] = { userKey, createdAt: Date.now() };
    persistSession(sha(token), db.sessions[sha(token)]); saveDb();
    setOnline();
    send(ws, { type: 'auth', name: me.name, token });
    send(ws, lobbyPayload(userKey));
    pushLobby();
  }
  function leaveRoom() {
    if (!me.room) return;
    const p = me.room.players.find(p => p.id === me.id);
    if (p) { p.ws = null; pushState(me.room); }
    me.room.spectators = me.room.spectators.filter(s => s.id !== me.id);
    me.room = null; me.symbol = null;
  }
  function joinRoom(room, name) {
    leaveRoom();
    const existing = room.players.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (existing.ws && existing.id !== me.id) return send(ws, { type: 'error', text: 'Ce nom est déjà pris dans cette partie.' });
      existing.ws = ws; existing.id = me.id; existing.userKey = me.userKey || existing.userKey;
      me.room = room; me.name = existing.name; me.symbol = existing.symbol;
    } else if (room.players.length < 2) {
      const symbol = room.players.length === 0 ? 'X' : 'O';
      room.players.push({ id: me.id, name, symbol, ws, userKey: me.userKey });
      me.room = room; me.name = name; me.symbol = symbol;
      if (room.players.length === 2 && !room.startedAt) { room.startedAt = Date.now(); startMoveTimer(room); }
    } else {
      room.spectators.push({ id: me.id, name, ws });
      me.room = room; me.name = name; me.symbol = null;
    }
    send(ws, { type: 'joined', code: room.code, symbol: me.symbol, name: me.name });
    pushState(room); pushLobby();
  }

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    const rawName = String(msg.name || '').trim().slice(0, 24);
    const name = me.userKey ? db.users[me.userKey].name : rawName; // connecté : nom du compte imposé

    if (msg.type === 'register' || msg.type === 'login') {
      const password = String(msg.password || '');
      if (!validName(rawName)) return send(ws, { type: 'error', text: 'Nom invalide (2 à 24 caractères, lettres/chiffres).' });
      if (password.length < 4 || password.length > 128) return send(ws, { type: 'error', text: 'Mot de passe : 4 caractères minimum.' });
      const key = rawName.toLowerCase();
      if (msg.type === 'register') {
        if (db.users[key]) return send(ws, { type: 'error', text: 'Ce nom est déjà pris. Connecte-toi ou choisis un autre nom.' });
        const salt = crypto.randomBytes(16).toString('hex');
        db.users[key] = { name: rawName, salt, hash: hashPassword(password, salt), wins: 0, losses: 0, played: 0, history: [], createdAt: new Date().toISOString(), lastSeen: null };
        persistUser(key); saveDb(); authSuccess(key);
      } else {
        const u = db.users[key];
        if (!u || !crypto.timingSafeEqual(Buffer.from(hashPassword(password, u.salt)), Buffer.from(u.hash)))
          return send(ws, { type: 'error', text: 'Nom ou mot de passe incorrect.' });
        authSuccess(key);
      }
    } else if (msg.type === 'auth') { // reprise de session (token navigateur)
      const sess = db.sessions[sha(String(msg.token || ''))];
      if (sess && db.users[sess.userKey]) authSuccess(sess.userKey);
      else send(ws, { type: 'authExpired' });
    } else if (msg.type === 'logout') {
      if (msg.token) { delete db.sessions[sha(String(msg.token))]; deleteSession(sha(String(msg.token))); }
      if (me.userKey && online.has(me.userKey)) online.get(me.userKey).delete(me);
      me.userKey = null; saveDb(); send(ws, { type: 'loggedOut' }); pushLobby();
    } else if (msg.type === 'lobby') {
      send(ws, lobbyPayload(me.userKey));
    } else if (msg.type === 'challenge') {
      if (!me.userKey) return send(ws, { type: 'error', text: 'Connecte-toi pour défier un joueur.' });
      const toKey = String(msg.to || '').trim().toLowerCase();
      if (toKey === me.userKey || !db.users[toKey]) return send(ws, { type: 'error', text: 'Joueur introuvable.' });
      if (userStatus(toKey) !== 'online') return send(ws, { type: 'error', text: 'Ce joueur n\'est pas disponible.' });
      const id = nextChallenge++;
      challenges.set(id, { from: me.userKey, to: toKey, expires: Date.now() + 60000 });
      setTimeout(() => challenges.delete(id), 60000);
      for (const conn of online.get(toKey) || []) send(conn.ws, { type: 'challengeReceived', id, from: me.name });
      send(ws, { type: 'challengeSent', to: db.users[toKey].name });
    } else if (msg.type === 'challengeRespond') {
      const ch = challenges.get(Number(msg.id));
      if (!ch || ch.to !== me.userKey) return;
      challenges.delete(Number(msg.id));
      const fromConns = [...(online.get(ch.from) || [])].filter(c => c.ws.readyState === 1);
      if (!msg.accept) { fromConns.forEach(c => send(c.ws, { type: 'challengeRefused', by: me.name })); return; }
      if (!fromConns.length) return send(ws, { type: 'error', text: 'Le joueur qui t\'a défié s\'est déconnecté.' });
      const room = newRoom(makeCode(rooms));
      fromConns[0].joinRoomExternal(room); // le défiant = X
      joinRoom(room, me.name);            // l'invité = O
    } else if (msg.type === 'create') {
      if (!name || !validName(name)) return send(ws, { type: 'error', text: 'Entre ton nom.' });
      joinRoom(newRoom(makeCode(rooms)), name);
    } else if (msg.type === 'join') {
      const room = rooms.get(String(msg.code || '').trim().toUpperCase());
      if (!room) return send(ws, { type: 'error', text: 'Code introuvable. Vérifie le code.' });
      if (!name || !validName(name)) return send(ws, { type: 'error', text: 'Entre ton nom.' });
      joinRoom(room, name);
    } else if (msg.type === 'move' && me.room && me.symbol) {
      playMove(me.room, me.symbol, Math.round(msg.x), Math.round(msg.y), false);
    } else if (msg.type === 'chat' && me.room && me.symbol) {
      const text = String(msg.text || '').trim().slice(0, 300); if (!text) return;
      const entry = { name: me.name, text };
      me.room.chat.push(entry); broadcast(me.room, { type: 'chat', ...entry });
    } else if (msg.type === 'rematch' && me.room && me.symbol) {
      const room = me.room;
      if (!room.winner) return;
      room.board.clear(); room.winner = null; room.winLine = null; room.manche++;
      room.turn = room.manche % 2 === 1 ? 'X' : 'O';
      room.startedAt = Date.now(); room.endedAt = null; room.endText = null; startMoveTimer(room); pushState(room); pushLobby();
    } else if (msg.type === 'abandon' && me.room && me.symbol) {
      const room = me.room; if (room.winner) return;
      const other = room.players.find(p => p.symbol !== me.symbol);
      if (other) finishManche(room, other.symbol, `${me.name} abandonne. ${other.name} gagne la manche.`);
    } else if (msg.type === 'leave') {
      leaveRoom(); pushLobby();
    }
  });

  me.joinRoomExternal = (room) => joinRoom(room, me.name);

  ws.on('close', () => {
    leaveRoom();
    if (me.userKey && online.has(me.userKey)) {
      online.get(me.userKey).delete(me);
      if (!online.get(me.userKey).size) online.delete(me.userKey);
    }
    pushLobby();
  });
});

server.listen(PORT, async () => {
  console.log(`Morpion en ligne : http://localhost:${PORT}`);
  if (USE_SUPABASE) {
    try { await loadSupabase(); pushLobby(); }
    catch (e) {
      console.error('⚠️ Supabase injoignable ou mal configuré :', e.message);
      console.error('   Le jeu continue en mode invité ; vérifie SUPABASE_URL, la clé service_role et supabase-schema.sql.');
    }
  }
});

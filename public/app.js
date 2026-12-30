const $ = id => document.getElementById(id);
const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
// Si le frontend est hébergé ailleurs (Vercel), mets l'adresse du serveur ici :
// const SERVER = 'wss://morpion-en-ligne.onrender.com';
const SERVER = `${wsProto}://${location.host}`;
let ws, mySymbol = null, myName = '', state = null;
let cell = 44, camX = 0, camY = 0; // caméra : coordonnées monde au centre

let accountName = null, pendingChallenge = null;
function connect(cb) {
  if (ws && ws.readyState === 1) return cb();
  ws = new WebSocket(SERVER);
  ws.onopen = () => {
    const token = localStorage.getItem('morpionToken');
    if (token) ws.send(JSON.stringify({ type: 'auth', token }));
    if (cb) cb();
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.type === 'error') $('error').textContent = m.text;
    if (m.type === 'auth') {
      accountName = m.name; myName = m.name;
      if (m.token) localStorage.setItem('morpionToken', m.token);
      $('authForm').hidden = true; $('authDone').hidden = false; $('lobbyCard').hidden = false;
      $('myAccountName').textContent = m.name; $('name').value = m.name; $('error').textContent = '';
    }
    if (m.type === 'authExpired') localStorage.removeItem('morpionToken');
    if (m.type === 'loggedOut') {
      accountName = null; localStorage.removeItem('morpionToken');
      $('authForm').hidden = false; $('authDone').hidden = true; $('lobbyCard').hidden = true;
    }
    if (m.type === 'lobby') renderLobby(m);
    if (m.type === 'challengeReceived') {
      pendingChallenge = m.id;
      $('challengeText').textContent = `⚔️ ${m.from} te défie !`;
      $('challengeBanner').hidden = false;
    }
    if (m.type === 'challengeSent') $('info').textContent = `Défi envoyé à ${m.to}… en attente de sa réponse.`;
    if (m.type === 'challengeRefused') $('info').textContent = `${m.by} a refusé ton défi.`;
    if (m.type === 'joined') { mySymbol = m.symbol; $('challengeBanner').hidden = true; $('info').textContent = ''; showGame(m.code); }
    if (m.type === 'state') { state = m; render(); }
    if (m.type === 'chat') addChat(m.name, m.text);
  };
  ws.onclose = () => { $('error').textContent = 'Connexion perdue. Recharge la page pour te reconnecter.'; };
}
function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
function renderLobby(m) {
  const icons = { online: '🟢 en ligne', playing: '🎮 en partie', offline: '⚪ hors ligne' };
  $('playersList').innerHTML = m.players.length ? m.players.map(p =>
    `<div class="playerRow"><span>${esc(p.name)}${p.me ? ' (toi)' : ''} — ${icons[p.status]} · ${p.wins}V/${p.losses}D</span>` +
    (p.status === 'online' && !p.me ? `<button data-challenge="${esc(p.name)}">Défier</button>` : '') + '</div>').join('')
    : '<p class="hint">Aucun joueur inscrit pour l\'instant.</p>';
  document.querySelectorAll('[data-challenge]').forEach(b => b.onclick = () => send({ type: 'challenge', to: b.dataset.challenge }));
  $('leaderboard').innerHTML = m.leaderboard.length ? '<ol>' + m.leaderboard.map((p, i) =>
    `<li>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : ''} ${esc(p.name)} — ${p.wins} victoire(s), ${p.losses} défaite(s), ${p.played} partie(s)</li>`).join('') + '</ol>'
    : '<p class="hint">Pas encore de parties classées.</p>';
  $('history').innerHTML = m.history.length ? '<ul>' + m.history.map(h =>
    `<li>${h.result === 'win' ? '✅ Victoire' : '❌ Défaite'} contre ${esc(h.opponent)} · ${new Date(h.date).toLocaleDateString('fr-FR')}</li>`).join('') + '</ul>'
    : '<p class="hint">Aucune partie jouée avec ce compte.</p>';
}
$('login').onclick = () => send({ type: 'login', name: $('authName').value.trim(), password: $('authPass').value });
$('register').onclick = () => send({ type: 'register', name: $('authName').value.trim(), password: $('authPass').value });
$('logout').onclick = () => send({ type: 'logout', token: localStorage.getItem('morpionToken') });
$('challengeAccept').onclick = () => { send({ type: 'challengeRespond', id: pendingChallenge, accept: true }); $('challengeBanner').hidden = true; };
$('challengeRefuse').onclick = () => { send({ type: 'challengeRespond', id: pendingChallenge, accept: false }); $('challengeBanner').hidden = true; };
$('quitGame').onclick = () => { send({ type: 'leave' }); $('game').hidden = true; $('home').hidden = false; state = null; mySymbol = null; $('chatLog').innerHTML = ''; delete $('chatLog').dataset.loaded; send({ type: 'lobby' }); };
connect(); // connexion immédiate : reprise de session + lobby
const send = o => connect(() => ws.send(JSON.stringify(o)));
const getName = () => { myName = accountName || $('name').value.trim(); if (!myName) { $('error').textContent = 'Entre ton nom.'; return null; } return myName; };

$('create').onclick = () => { const n = getName(); if (n) send({ type: 'create', name: n }); };
$('join').onclick = () => { const n = getName(); if (n) send({ type: 'join', name: n, code: $('joinCode').value }); };
$('rematch').onclick = () => send({ type: 'rematch' });
$('abandon').onclick = () => { if (confirm('Abandonner la manche ?')) send({ type: 'abandon' }); };
$('chatSend').onclick = sendChat;
$('chatInput').onkeydown = e => { if (e.key === 'Enter') sendChat(); };
document.querySelectorAll('.quick button').forEach(b => b.onclick = () => send({ type: 'chat', text: b.dataset.q }));
function sendChat() { const t = $('chatInput').value.trim(); if (t) { send({ type: 'chat', text: t }); $('chatInput').value = ''; } }
function addChat(name, text) {
  const d = document.createElement('div');
  d.innerHTML = `<b></b> : <span></span>`;
  d.querySelector('b').textContent = name; d.querySelector('span').textContent = text;
  $('chatLog').appendChild(d); $('chatLog').scrollTop = 1e9;
}

function showGame(code) {
  $('home').hidden = true; $('game').hidden = false;
  $('status').textContent = `Code de la partie : ${code} — partage-le à ton adversaire`;
}
// ---------- Plateau sans limites ----------
const boardEl = $('board'), wrap = $('boardWrap');
function render() {
  if (!state) return;
  const [px, po] = [state.players.find(p => p.symbol === 'X'), state.players.find(p => p.symbol === 'O')];
  $('scorebar').textContent = `Manche ${state.manche} · ${px ? px.name : '?'} (X) ${state.score.X} — ${state.score.O} ${po ? po.name : 'en attente…'} (O)`;
  $('status').textContent = state.winner
    ? `🏆 ${(state.players.find(p => p.symbol === state.winner) || {}).name} gagne ! Code : ${state.code}`
    : state.players.length < 2 ? `En attente d'un adversaire… Code : ${state.code}`
    : state.turn === mySymbol ? 'À toi de jouer !' : `Au tour de ${(state.players.find(p => p.symbol === state.turn) || {}).name}…`;
  $('rematch').hidden = !state.winner || !mySymbol;
  if (state.chat && !$('chatLog').dataset.loaded) {
    state.chat.forEach(c => addChat(c.name, c.text)); $('chatLog').dataset.loaded = 1;
  }
  drawBoard();
}
function drawBoard() {
  const W = wrap.clientWidth, H = wrap.clientHeight;
  const marks = new Map((state ? state.board : []).map(m => [`${m.x},${m.y}`, m.s]));
  const win = new Set((state && state.winLine ? state.winLine : []).map(m => `${m.x},${m.y}`));
  boardEl.innerHTML = '';
  const x0 = Math.floor(camX - W / 2 / cell), x1 = Math.ceil(camX + W / 2 / cell);
  const y0 = Math.floor(camY - H / 2 / cell), y1 = Math.ceil(camY + H / 2 / cell);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const d = document.createElement('div');
    d.className = 'cell' + (marks.has(`${x},${y}`) ? ' ' + marks.get(`${x},${y}`).toLowerCase() : '') + (win.has(`${x},${y}`) ? ' win' : '');
    d.style.cssText = `left:${W / 2 + (x - camX) * cell}px;top:${H / 2 + (y - camY) * cell}px;width:${cell}px;height:${cell}px;font-size:${cell * 0.65}px`;
    d.textContent = marks.get(`${x},${y}`) || '';
    d.dataset.x = x; d.dataset.y = y;
    boardEl.appendChild(d);
  }
}
let drag = null, lastTap = { t: 0, x: null, y: null };
wrap.addEventListener('pointerdown', e => { drag = { px: e.clientX, py: e.clientY, camX, camY, moved: false }; });
wrap.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.px, dy = e.clientY - drag.py;
  if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
  camX = drag.camX - dx / cell; camY = drag.camY - dy / cell; drawBoard();
});
wrap.addEventListener('pointerup', e => {
  const wasDrag = drag && drag.moved; drag = null;
  if (wasDrag || !e.target.dataset.x) return;
  const x = +e.target.dataset.x, y = +e.target.dataset.y, now = Date.now();
  if (lastTap.x === x && lastTap.y === y && now - lastTap.t < 450) {
    if (mySymbol && state && state.turn === mySymbol && !state.winner) send({ type: 'move', x, y });
    lastTap = { t: 0, x: null, y: null };
  } else lastTap = { t: now, x, y };
});
$('zoomIn').onclick = () => { cell = Math.min(90, cell + 8); drawBoard(); };
$('zoomOut').onclick = () => { cell = Math.max(22, cell - 8); drawBoard(); };
$('centerBtn').onclick = () => {
  if (state && state.board.length) { const l = state.board[state.board.length - 1]; camX = l.x; camY = l.y; }
  else { camX = 0; camY = 0; }
  drawBoard();
};
window.onresize = drawBoard;

// Chronomètres : temps de partie + temps restant pour jouer (60 s)
setInterval(() => {
  if (!state || $('game').hidden) return;
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let txt = '';
  if (state.startedAt) txt += `⏳ Partie : ${fmt((Date.now() - state.startedAt) / 1000)}`;
  if (state.moveDeadline && !state.winner) txt += ` · ⏱ Coup : ${Math.max(0, Math.ceil((state.moveDeadline - Date.now()) / 1000))} s`;
  $('timers').textContent = txt;
}, 500);
drawBoard();

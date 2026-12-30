const $ = id => document.getElementById(id);
const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
// Si le frontend est hébergé ailleurs (Vercel), mets l'adresse du serveur ici :
// const SERVER = 'wss://morpion-en-ligne.onrender.com';
const SERVER = `${wsProto}://${location.host}`;
let ws, mySymbol = null, myName = '', state = null;
let cell = 44, camX = 0, camY = 0; // caméra : coordonnées monde au centre

let accountName = null, pendingChallenge = null;
let pendingMove = null, unreadChat = 0;
const SCREENS = { home: 'home', players: 'screenPlayers', ranking: 'screenRanking', history: 'screenHistory' };
let currentScreen = 'home';
function showScreen(name) {
  currentScreen = name;
  for (const [key, id] of Object.entries(SCREENS)) $(id).hidden = key !== name;
  $('game').hidden = true;
  document.querySelectorAll('#tabbar [data-screen]').forEach(b => {
    const active = b.dataset.screen === name;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  window.scrollTo({ top: 0 });
}
function setTabbar(visible) {
  $('tabbar').hidden = !visible;
  document.body.classList.toggle('has-tabbar', visible);
}
document.querySelectorAll('#tabbar [data-screen]').forEach(b => b.onclick = () => showScreen(b.dataset.screen));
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
      $('authForm').hidden = true; $('authDone').hidden = false; setTabbar(true); if ($('game').hidden) showScreen('players');
      $('myAccountName').textContent = m.name; $('avatarLetter').textContent = m.name.charAt(0).toUpperCase(); $('name').value = m.name; $('error').textContent = '';
    }
    if (m.type === 'authExpired') localStorage.removeItem('morpionToken');
    if (m.type === 'loggedOut') {
      accountName = null; localStorage.removeItem('morpionToken');
      $('authForm').hidden = false; $('authDone').hidden = true; setTabbar(false); showScreen('home');
    }
    if (m.type === 'lobby') renderLobby(m);
    if (m.type === 'challengeReceived') {
      pendingChallenge = m.id;
      $('challengeText').textContent = `${m.from} te défie en duel !`;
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
  const labels = { online: 'En ligne', playing: 'En partie', offline: 'Hors ligne' };
  const onlineCount = m.players.filter(p => p.status !== 'offline').length;
  $('playersSummary').textContent = `${onlineCount} joueur${onlineCount > 1 ? 's' : ''} connecté${onlineCount > 1 ? 's' : ''} · ${m.players.length} inscrit${m.players.length > 1 ? 's' : ''} au total. Défie un joueur en ligne en un clic.`;
  $('playersList').innerHTML = m.players.length ? m.players.map(p =>
    `<div class="playerRow${p.me ? ' me' : ''}"><span class="p-avatar">${esc(p.name.charAt(0).toUpperCase())}<i class="dot ${p.status}"></i></span><span class="who"><b>${esc(p.name)}${p.me ? ' <em class="you">Toi</em>' : ''}</b><small class="st-${p.status}">${labels[p.status]}</small><small>${p.wins} victoire${p.wins > 1 ? 's' : ''} · ${p.losses} défaite${p.losses > 1 ? 's' : ''}</small></span>` +
    (p.status === 'online' && !p.me ? `<button class="primary challenge-btn" data-challenge="${esc(p.name)}">⚔ Défier</button>` : '') + '</div>').join('')
    : '<p class="empty">Aucun joueur inscrit pour l\'instant.</p>';
  document.querySelectorAll('[data-challenge]').forEach(b => b.onclick = () => send({ type: 'challenge', to: b.dataset.challenge }));
  const medals = ['🥇', '🥈', '🥉'];
  $('leaderboard').innerHTML = m.leaderboard.length ? m.leaderboard.map((p, i) =>
    `<div class="rankRow${i < 3 ? ' top' + (i + 1) : ''}${accountName && p.name === accountName ? ' me' : ''}"><span class="rank">${medals[i] || (i + 1)}</span><span class="who"><b>${esc(p.name)}${accountName && p.name === accountName ? ' <em class="you">Toi</em>' : ''}</b></span><span class="num wins">${p.wins}</span><span class="num">${p.losses}</span><span class="num">${p.played}</span></div>`).join('')
    : '<p class="empty">Pas encore de parties classées.</p>';
  const wins = m.history.filter(h => h.result === 'win').length;
  $('historySummary').textContent = m.history.length
    ? `${wins} victoire${wins > 1 ? 's' : ''} · ${m.history.length - wins} défaite${m.history.length - wins > 1 ? 's' : ''} sur ${m.history.length > 1 ? 'tes ' + m.history.length + ' dernières manches' : 'ta dernière manche'}.`
    : 'Tes dernières manches jouées avec ce compte.';
  $('history').innerHTML = m.history.length ? m.history.map(h =>
    `<div class="histRow"><span class="p-avatar">${esc(h.opponent.charAt(0).toUpperCase())}</span><span class="who"><b>${esc(h.opponent)}</b><small>${new Date(h.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}${h.manche ? ' · Manche ' + h.manche : ''}</small></span><span class="res ${h.result === 'win' ? 'win' : 'loss'}">${h.result === 'win' ? 'Victoire' : 'Défaite'}</span></div>`).join('')
    : '<p class="empty">Aucune partie jouée avec ce compte. Défie un joueur pour commencer.</p>';
}
$('login').onclick = () => send({ type: 'login', name: $('authName').value.trim(), password: $('authPass').value });
$('register').onclick = () => send({ type: 'register', name: $('authName').value.trim(), password: $('authPass').value });
$('logout').onclick = () => send({ type: 'logout', token: localStorage.getItem('morpionToken') });
$('challengeAccept').onclick = () => { send({ type: 'challengeRespond', id: pendingChallenge, accept: true }); $('challengeBanner').hidden = true; };
$('challengeRefuse').onclick = () => { send({ type: 'challengeRespond', id: pendingChallenge, accept: false }); $('challengeBanner').hidden = true; };
function quitToLobby() { send({ type: 'leave' }); setTabbar(!!accountName); showScreen(accountName ? 'players' : 'home'); state = null; mySymbol = null; pendingMove = null; unreadChat = 0; updateChatBadge(); $('chatPanel').hidden = true; $('endOverlay').hidden = true; $('chatLog').innerHTML = ''; delete $('chatLog').dataset.loaded; send({ type: 'lobby' }); }
$('quitGame').onclick = quitToLobby;
$('endQuit').onclick = quitToLobby;
$('endRematch').onclick = () => send({ type: 'rematch' });
function updateChatBadge() { const b = $('chatBadge'); b.hidden = unreadChat <= 0; b.textContent = unreadChat > 99 ? '99+' : unreadChat; }
$('chatFab').onclick = () => { const panel = $('chatPanel'); panel.hidden = !panel.hidden; if (!panel.hidden) { unreadChat = 0; updateChatBadge(); $('chatLog').scrollTop = 1e9; $('chatInput').focus(); } };
$('chatClose').onclick = () => { $('chatPanel').hidden = true; };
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
function addChat(name, text, historical) {
  if (!historical && name !== myName && name !== 'Système' && $('chatPanel').hidden) { unreadChat++; updateChatBadge(); }
  const d = document.createElement('div');
  d.className = 'msg' + (name === myName ? ' me' : '');
  d.innerHTML = `<b></b><span></span>`;
  d.querySelector('b').textContent = name; d.querySelector('span').textContent = text;
  $('chatLog').appendChild(d); $('chatLog').scrollTop = 1e9;
}

function showGame(code) {
  for (const id of Object.values(SCREENS)) $(id).hidden = true;
  $('game').hidden = false; setTabbar(false);
  pendingMove = null; unreadChat = 0; updateChatBadge();
  $('chatPanel').hidden = true; $('endOverlay').hidden = true;
  $('status').textContent = 'En attente d\'un adversaire…';
}
// ---------- Plateau sans limites ----------
const boardEl = $('board'), wrap = $('boardWrap');
function render() {
  if (!state) return;
  const [px, po] = [state.players.find(p => p.symbol === 'X'), state.players.find(p => p.symbol === 'O')];
  const card = (p, sym, pts, side) => `<div class="player-card ${side}${state.turn === sym && !state.winner && state.players.length > 1 ? ' turn' : ''}"><span class="sym ${sym.toLowerCase()}">${sym}</span><span class="who"><b>${esc(p ? p.name : 'En attente…')}</b><small>${state.winner === sym ? 'Vainqueur' : state.turn === sym && state.players.length > 1 && !state.winner ? 'À jouer' : 'Joueur ' + sym}</small></span><span class="pts">${pts}</span></div>`;
  $('scorebar').innerHTML = card(px, 'X', state.score.X, 'left') +
    `<div class="score-mid">Manche<b>${state.manche}</b></div>` + card(po, 'O', state.score.O, 'right');
  const winnerName = state.winner ? (state.players.find(p => p.symbol === state.winner) || {}).name : null;
  $('status').textContent = state.winner
    ? `${winnerName} gagne la manche !`
    : state.players.length < 2 ? `En attente d'un adversaire… Code à partager : ${state.code}`
    : state.turn === mySymbol ? (pendingMove ? 'Case marquée — clique encore la même case pour valider.' : 'À toi de jouer ! Clique une case pour la marquer.') : `Au tour de ${(state.players.find(p => p.symbol === state.turn) || {}).name}…`;
  $('rematch').hidden = !state.winner || !mySymbol;
  $('abandon').hidden = !!state.winner;
  // Écran de fin pour les deux joueurs, chronomètre figé
  const showEnd = !!state.winner && !!mySymbol;
  $('endOverlay').hidden = !showEnd;
  if (showEnd) {
    $('endTitle').textContent = state.winner === mySymbol ? 'Tu gagnes la manche !' : `${winnerName} gagne la manche`;
    $('endText').textContent = state.endText || `Manche ${state.manche} terminée.`;
    const dur = state.startedAt && state.endedAt ? Math.max(0, Math.floor((state.endedAt - state.startedAt) / 1000)) : null;
    $('endMeta').textContent = `Score ${state.score.X} – ${state.score.O}` + (dur !== null ? ` · Durée ${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}` : '');
  }
  if (pendingMove && (state.winner || state.turn !== mySymbol || state.board.some(m => m.x === pendingMove.x && m.y === pendingMove.y))) pendingMove = null;
  if (state.chat && !$('chatLog').dataset.loaded) {
    state.chat.forEach(c => addChat(c.name, c.text, true)); $('chatLog').dataset.loaded = 1;
  }
  drawBoard();
}
function drawBoard() {
  const W = wrap.clientWidth, H = wrap.clientHeight;
  const marks = new Map((state ? state.board : []).map(m => [`${m.x},${m.y}`, m.s]));
  const win = new Set((state && state.winLine ? state.winLine : []).map(m => `${m.x},${m.y}`));
  const lastM = state && state.board.length ? state.board[state.board.length - 1] : null;
  const lastKey = lastM ? `${lastM.x},${lastM.y}` : '';
  boardEl.innerHTML = '';
  const x0 = Math.floor(camX - W / 2 / cell), x1 = Math.ceil(camX + W / 2 / cell);
  const y0 = Math.floor(camY - H / 2 / cell), y1 = Math.ceil(camY + H / 2 / cell);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const d = document.createElement('div');
    const isPending = pendingMove && pendingMove.x === x && pendingMove.y === y && !marks.has(`${x},${y}`);
    d.className = 'cell' + (marks.has(`${x},${y}`) ? ' ' + marks.get(`${x},${y}`).toLowerCase() : '') + (win.has(`${x},${y}`) ? ' win' : '') + (`${x},${y}` === lastKey ? ' last' : '') + (isPending ? ' pending ' + (mySymbol || '').toLowerCase() : '');
    d.style.cssText = `left:${W / 2 + (x - camX) * cell}px;top:${H / 2 + (y - camY) * cell}px;width:${cell}px;height:${cell}px;font-size:${cell * 0.65}px`;
    d.textContent = marks.get(`${x},${y}`) || (isPending ? mySymbol : '');
    d.dataset.x = x; d.dataset.y = y;
    boardEl.appendChild(d);
  }
}
let drag = null;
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
  if (!mySymbol || !state || state.turn !== mySymbol || state.winner || state.players.length < 2) return;
  const x = +e.target.dataset.x, y = +e.target.dataset.y;
  if (state.board.some(m => m.x === x && m.y === y)) return; // case occupée
  if (pendingMove && pendingMove.x === x && pendingMove.y === y) {
    pendingMove = null;
    send({ type: 'move', x, y }); // 2e clic sur la même case : valider
  } else {
    pendingMove = { x, y }; // 1er clic : marquer / déplacer la marque
    render();
  }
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
  if (state.startedAt) {
    const end = state.winner ? (state.endedAt || state.startedAt) : Date.now();
    txt += state.winner ? `Durée ${fmt((end - state.startedAt) / 1000)}` : `Partie ${fmt((end - state.startedAt) / 1000)}`;
  }
  if (state.moveDeadline && !state.winner) txt += ` · Coup : ${Math.max(0, Math.ceil((state.moveDeadline - Date.now()) / 1000))} s`;
  $('timers').textContent = txt;
}, 500);
drawBoard();

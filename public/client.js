const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);

let ws, myId = null;
let world = { W: 3200, H: 1800, walls: [], playerR: 16 };
let weapons = {}, order = [], slotsN = 4;
let players = [], bullets = [], items = [], mines = [], gren = [], smokes = [], fires = [];
// 서버가 보내주는 내 인벤토리 정보: inv 항목 = 0(빈칸) | [무기, 탄약] | 'medkit' | 'drink' | 'mine' | 'grenade' | 'smoke'
let me = { sel: 0, inv: [0, 0, 0, 0], rl: 0, rd: 0, use: null, bst: 0 };
const prev = new Map(); // id -> {x,y}  (보간용)
let lastStateAt = 0, itemsReceivedAt = 0;

const input = { mx: 0, my: 0, shoot: false, angle: 0, slot: 0, reload: false, use: false, pick: false, drop: false };
const keyState = { up: false, down: false, left: false, right: false };
const mouse = { x: 0, y: 0 };

let touchMode = false;
const VIEW_W = 1280, VIEW_H = 720; // 기기와 상관없이 비슷한 시야를 갖도록 배율 고정
let scale = 1;

const ITEM_NAME = { medkit: '구급상자', drink: '에너지드링크', mine: '지뢰', grenade: '수류탄', smoke: '연막탄', molotov: '화염병', flash: '섬광탄', dynamite: '다이너마이트' };
const ITEM_HINT = {
  medkit: 'HP +60', drink: '이동속도 ↑', mine: '발밑에 설치', grenade: '조준 방향으로 투척', smoke: '조준 방향으로 투척', molotov: '불바다 6초', flash: '시야를 하얗게', dynamite: '대폭발',
};
const KICK = { pistol: 3, revolver: 6, smg: 2, rifle: 3, shotgun: 7, dmr: 5, sniper: 9, lmg: 3, rocket: 10, bat: 4, crossbow: 5, boomerang: 2, uzi: 2, ak47: 4, deagle: 6, sawedoff: 9, autoshotgun: 6, minigun: 3, antimat: 12, railgun: 11, glauncher: 8, taser: 2, knives: 2 };

/* 이펙트 상태 */
const particles = [];
const flashes = [];      // 총구 화염
const rings = [];        // 폭발 링
const arcs = [];         // 방망이 스윙
let shake = 0;
let damageFlash = 0;
let hitMarker = 0;
let killMarker = 0;

function resize() {
  canvas.width = innerWidth; canvas.height = innerHeight;
  scale = Math.max(canvas.width / VIEW_W, canvas.height / VIEW_H);
  updateRotate();
}
function updateRotate() {
  $('rotate').style.display = (touchMode && innerHeight > innerWidth) ? 'flex' : 'none';
}
addEventListener('resize', resize);

/* ---------------- 입력 방식(마우스/터치) 자동 전환 ---------------- */
function setTouchMode(on) {
  if (touchMode === on) return;
  touchMode = on;
  document.body.classList.toggle('touch', on);
  stick.move = null; stick.aim = null; input.shoot = false;
  lastBoardKey = '';
  updateRotate();
}
addEventListener('pointerdown', (e) => setTouchMode(e.pointerType === 'touch'), true);
addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') setTouchMode(false); }, true);

/* ---------------- 사운드 (WebAudio 합성, 파일 불필요) ---------------- */
let actx = null;
function ac() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'square', vol = 0.08, slideTo = null) {
  const a = ac(); if (!a || vol <= 0.001) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + dur);
  g.gain.setValueAtTime(vol, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g).connect(a.destination);
  o.start(); o.stop(a.currentTime + dur);
}
function noise(dur, vol = 0.15, cutoff = 2500) {
  const a = ac(); if (!a || vol <= 0.001) return;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination); src.start();
}
function volAt(x, y) {
  const p = players.find((q) => q.id === myId);
  if (!p) return 1;
  return Math.max(0, 1 - Math.hypot(p.x - x, p.y - y) / 1100);
}
const SND = { uzi: 'smg', ak47: 'rifle', deagle: 'revolver', sawedoff: 'shotgun', autoshotgun: 'shotgun', minigun: 'lmg', antimat: 'sniper', glauncher: 'rocket', knives: 'boomerang', shuriken: 'boomerang' };
const SFX = {
  shot(w, v) {
    if(v<=0.001)return;
    if (['toaster','pizza','rubberduck','soap'].includes(w)) {tone(420,0.16,'triangle',0.10*v,140);noise(0.05,0.07*v,1000);return;}
    if (w==='watergun') {noise(0.07,0.12*v,1300);tone(520,0.05,'sine',0.035*v,240);return;}
    if (['remote','pulse','nova','needle'].includes(w)) {tone(w==='nova'?300:1200,0.18,'sawtooth',0.09*v,w==='nova'?80:300);return;}

    if (w === 'slipper' || w === 'rock' || w === 'banana') { tone(520, 0.14, 'triangle', 0.13 * v, 140); noise(0.035, 0.06 * v, 1400); return; }
    if (w === 'amongus') { tone(320, 0.14, 'square', 0.07 * v, 500); tone(640, 0.22, 'triangle', 0.08 * v, 180); return; }
    if (w === 'ohio') { tone(180, 0.2, 'sawtooth', 0.08 * v, 850); return; }
    if (w === 'cola') { noise(0.065, 0.13 * v, 1800); return; }
    if (['plasma', 'burstlaser', 'frost', 'ricochet'].includes(w)) { tone(1100, 0.17, 'triangle', 0.10 * v, 230); return; }
    w = SND[w] || w;
    switch (w) {
      case 'railgun': tone(1800, 0.25, 'sawtooth', 0.12 * v, 200); noise(0.1, 0.1 * v, 6000); break;
      case 'taser': tone(1200, 0.2, 'square', 0.07 * v, 300); break;
      case 'flame': noise(0.1, 0.16 * v, 1600); break;
      case 'shotgun': noise(0.22, 0.30 * v, 1800); tone(110, 0.15, 'sawtooth', 0.10 * v, 50); break;
      case 'smg': noise(0.06, 0.14 * v, 3500); tone(260, 0.05, 'square', 0.04 * v, 120); break;
      case 'rifle': noise(0.08, 0.20 * v, 2800); tone(170, 0.08, 'sawtooth', 0.07 * v, 80); break;
      case 'lmg': noise(0.09, 0.24 * v, 2200); tone(120, 0.09, 'sawtooth', 0.09 * v, 60); break;
      case 'revolver': noise(0.14, 0.30 * v, 2200); tone(140, 0.12, 'square', 0.09 * v, 60); break;
      case 'dmr': noise(0.16, 0.28 * v, 2400); tone(150, 0.14, 'sawtooth', 0.09 * v, 50); break;
      case 'sniper': noise(0.32, 0.34 * v, 1500); tone(90, 0.3, 'sawtooth', 0.14 * v, 35); break;
      case 'rocket': noise(0.4, 0.22 * v, 900); tone(80, 0.35, 'sawtooth', 0.10 * v, 200); break;
      case 'crossbow': tone(420, 0.12, 'triangle', 0.10 * v, 140); noise(0.05, 0.08 * v, 4000); break;
      case 'boomerang': tone(500, 0.18, 'triangle', 0.07 * v, 300); break;
      default: noise(0.09, 0.20 * v, 3000); tone(200, 0.08, 'square', 0.07 * v, 90);
    }
  },
  boom(v) { noise(0.7, 0.55 * v, 700); tone(55, 0.5, 'sawtooth', 0.18 * v, 28); },
  hit(v) { tone(620, 0.06, 'square', 0.07 * v, 380); },
  kill(v) { tone(440, 0.22, 'sawtooth', 0.09 * v, 120); noise(0.15, 0.12 * v, 1200); },
  wall(v) { noise(0.04, 0.05 * v, 5000); },
  reload(v) { tone(900, 0.04, 'square', 0.05 * v); setTimeout(() => tone(600, 0.05, 'square', 0.05 * v), 160); },
  pick(v) { tone(660, 0.08, 'triangle', 0.09 * v); setTimeout(() => tone(990, 0.1, 'triangle', 0.09 * v), 80); },
  heal(v) { tone(520, 0.1, 'triangle', 0.09 * v); setTimeout(() => tone(780, 0.12, 'triangle', 0.09 * v), 90); setTimeout(() => tone(1040, 0.16, 'triangle', 0.09 * v), 190); },
  drink(v) { noise(0.25, 0.10 * v, 6000); tone(300, 0.25, 'sawtooth', 0.05 * v, 900); },
  swing(v) { noise(0.12, 0.16 * v, 1400); tone(240, 0.1, 'triangle', 0.08 * v, 90); },
  plant(v) { tone(300, 0.06, 'square', 0.07 * v); setTimeout(() => tone(300, 0.06, 'square', 0.07 * v), 120); },
  throw(v) { noise(0.1, 0.1 * v, 2000); },
  hiss(v) { noise(0.9, 0.16 * v, 7000); },
  flash(v) { tone(2400, 0.4, 'sine', 0.09 * v, 500); },
  hurt() { tone(140, 0.18, 'sawtooth', 0.12, 60); },
  dingMe() { tone(1100, 0.07, 'triangle', 0.09, 1500); },
};

/* ---------------- 파티클 ---------------- */
function burst(x, y, n, color, speed, life) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.4), max: life, color });
  }
}

function handleEvents(evs) {
  for (const e of evs) {
    const v = volAt(e.x != null ? e.x : 0, e.y != null ? e.y : 0);
    if (e.k === 'shot') {
      SFX.shot(e.w, v);
      const wi = weapons[e.w];
      if (wi && wi.style) burst(e.x + Math.cos(e.a) * 24, e.y + Math.sin(e.a) * 24, 4, wi.col, 90, 0.25);
      flashes.push({ x: e.x + Math.cos(e.a) * 24, y: e.y + Math.sin(e.a) * 24, life: 0.06 });
      if (e.id === myId) shake = Math.max(shake, KICK[e.w] || 3);
    } else if (e.k === 'hit') {
      burst(e.x, e.y, e.kill ? 22 : 8, e.kill ? '#f85149' : '#ff7b72', e.kill ? 220 : 130, e.kill ? 0.6 : 0.35);
      if (e.kill) SFX.kill(v); else SFX.hit(v);
      if (e.by === myId && e.target !== myId) { hitMarker = 0.18; if (e.kill) killMarker = 0.5; SFX.dingMe(); }
      if (e.target === myId) { damageFlash = 0.45; shake = Math.max(shake, 6); SFX.hurt(); }
    } else if (e.k === 'boom') {
      rings.push({ x: e.x, y: e.y, r: e.r, life: 0.45, max: 0.45, color: weapons[e.w]?.style ? weapons[e.w].col : null });
      if (e.w === 'amongus') burst(e.x, e.y, 28, '#f43f5e', 280, 0.75);
      burst(e.x, e.y, 40, '#ff9f43', 340, 0.7);
      burst(e.x, e.y, 16, '#f85149', 200, 0.6);
      SFX.boom(v);
      shake = Math.max(shake, 14 * v);
    } else if (e.k === 'wall') {
      burst(e.x, e.y, 3, '#8b949e', 90, 0.2);
      SFX.wall(v * 0.6);
    } else if (e.k === 'reload') {
      SFX.reload(v);
    } else if (e.k === 'pick') {
      burst(e.x, e.y, 12, itemColor(e.t, e.w), 140, 0.45);
      SFX.pick(e.id === myId ? 1 : v);
    } else if (e.k === 'swing') {
      const wi = weapons[e.w];
      arcs.push({ x: e.x, y: e.y, a: e.a, r: e.r || 50, w: e.arc || 1, life: 0.16, max: 0.16, color: wi && wi.style ? wi.col : null });
      if (e.w === 'bonk' || e.w === 'hammer') { tone(260, 0.19, 'triangle', 0.16 * v, 65); }
      else if (e.w === 'chicken') { tone(950, 0.12, 'sawtooth', 0.075 * v, 350); }
      else if (e.w === 'keyboard') { noise(0.09, 0.14 * v, 3700); }
      else if (e.w === 'fish') { noise(0.13, 0.15 * v, 900); }
      else SFX.swing(e.id === myId ? 1 : v);
      if (e.id === myId) shake = Math.max(shake, 3);
    } else if (e.k === 'flash') {
      SFX.flash(v);
      burst(e.x, e.y, 14, '#ffffff', 260, 0.35);
    } else if (e.k === 'fire') {
      burst(e.x, e.y, 24, '#ff9f43', 200, 0.6);
      SFX.boom(v * 0.35);
    } else if (e.k === 'plant') {
      burst(e.x, e.y, 6, '#ff7b72', 60, 0.3);
      SFX.plant(v);
    } else if (e.k === 'throw') {
      SFX.throw(v);
    } else if (e.k === 'smoke') {
      SFX.hiss(v);
    } else if (e.k === 'heal') {
      burst(e.x, e.y, 18, '#3fb950', 150, 0.6);
      SFX.heal(e.id === myId ? 1 : v);
    } else if (e.k === 'boost') {
      burst(e.x, e.y, 18, '#e3b341', 170, 0.6);
      SFX.drink(e.id === myId ? 1 : v);
    }
  }
}

/* ---------------- 접속 ---------------- */
async function boot() {
  let user, providers;
  try {
    const r = await fetch('/api/me');
    ({ user, providers } = await r.json());
  } catch (err) {
    showMsg('게임 서버에 연결할 수 없습니다.\n정적 사이트(GitHub Pages 등)로 열었거나 Node 서버가 실행 중이 아닙니다.');
    $('msg').style.whiteSpace = 'pre-line';
    return;
  }
  if (!user) {
    $('login').style.display = 'flex';
    $('b-github').style.display = providers.github ? 'block' : 'none';
    $('b-google').style.display = providers.google ? 'block' : 'none';
    $('b-guest').style.display = providers.guest ? 'block' : 'none';
    if (!providers.github && !providers.google && !providers.guest) $('none').style.display = 'block';
    return;
  }
  $('who').textContent = user.name;
  askNickname(user.name);
}

function askNickname(defaultName) {
  let saved = '';
  try { saved = localStorage.getItem('nick') || ''; } catch (e) {}
  const box = $('nick'), inp = $('nickinput');
  box.style.display = 'flex';
  inp.value = saved || defaultName || '';
  if (!touchMode) { inp.focus(); inp.select(); }
  const go = () => {
    const name = inp.value.replace(/[<>]/g, '').trim().slice(0, 12) || defaultName || 'Player';
    try { localStorage.setItem('nick', name); } catch (e) {}
    box.style.display = 'none';
    $('who').textContent = name;
    ac(); // 사용자 클릭 시점에 오디오 활성화
    connect(name);
  };
  $('nickbtn').onclick = go;
  inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

function showMsg(t) { const m = $('msg'); if (t) { m.textContent = t; m.style.display = 'flex'; } else m.style.display = 'none'; }

function connect(name) {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?name=${encodeURIComponent(name)}`);
  showMsg('서버에 연결하는 중... (10초 이상 걸리면 잠시 후 새로고침)');
  ws.onopen = () => showMsg('연결됨, 게임 데이터를 기다리는 중...');
  ws.onerror = () => showMsg('연결 오류가 발생했습니다. 새로고침 해주세요.');
  ws.onclose = (e) => showMsg(`연결이 끊어졌습니다 (코드 ${e.code}). 새로고침 해주세요.`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'init') {
      showMsg('');
      myId = m.id;
      world = { W: m.W, H: m.H, walls: m.walls, playerR: m.playerR };
      weapons = m.weapons || {}; order = m.order || order; slotsN = m.slots || 4;
    } else if (m.t === 'state') {
      for (const p of players) prev.set(p.id, { x: p.x, y: p.y });
      players = m.players; bullets = m.bullets;
      if (m.items) { items = m.items; itemsReceivedAt = performance.now(); } // 만료 시간은 서버 기준
      mines = m.mines || []; gren = m.gr || []; smokes = m.sm || []; fires = m.fr || [];
      lastStateAt = performance.now();
      if (m.ev) handleEvents(m.ev);
      renderBoard();
    } else if (m.t === 'me') {
      me = m;
    } else if (m.t === 'feed') addFeed(m.msg);
    else if (m.t === 'chat') addChat(m.name, m.msg);
    else if (m.t === 'kicked') { ws.onclose = null; showMsg('다른 곳에서 접속하여 연결이 종료되었습니다.'); }
  };
}

function addFeed(msg) {
  const d = document.createElement('div'); d.textContent = msg; $('feed').appendChild(d);
  setTimeout(() => d.remove(), 6000);
  const lim = touchMode ? 3 : 6;
  while ($('feed').children.length > lim) $('feed').firstChild.remove();
}

let lastBoardKey = '';
function renderBoard() {
  const top = [...players].sort((a, b) => b.score - a.score).slice(0, touchMode ? 4 : 8);
  const key = touchMode + JSON.stringify(top.map((p) => [p.id === myId, p.name, p.score, p.deaths]));
  if (key === lastBoardKey) return;
  lastBoardKey = key;
  const b = $('board'); b.innerHTML = '<h4>SCOREBOARD (K / D)</h4>';
  for (const p of top) {
    const row = document.createElement('div');
    row.style.fontWeight = p.id === myId ? '700' : '400';
    const n = document.createElement('span'); n.textContent = p.name;
    const s = document.createElement('span'); s.textContent = `${p.score} / ${p.deaths}`;
    row.append(n, s); b.appendChild(row);
  }
}

/* ---------------- 인벤토리 헬퍼 ---------------- */
function heldEntry() { return me.inv[input.slot] || null; }
function heldIsGun() { return Array.isArray(heldEntry()); }
function heldIsConsumable() { return typeof heldEntry() === 'string'; }
function invFull() { return me.inv.every((e) => !!e); }
function lootRemaining(it, now = performance.now()) {
  return Number.isFinite(it[5]) ? Math.max(0, it[5] - (now - itemsReceivedAt) / 1000) : Infinity;
}
function nearestGround() {
  const p = players.find((q) => q.id === myId);
  if (!p || !p.alive) return null;
  let best = null, bd = 100;
  for (const it of items) {
    if (lootRemaining(it) <= 0 || (it[6] || 0) > (performance.now() - itemsReceivedAt) / 1000) continue;
    const d = Math.hypot(it[2] - p.x, it[3] - p.y);
    if (d < bd && !world.walls.some(w => {
      const dx = it[2] - p.x, dy = it[3] - p.y;
      let lo = 0, hi = 1;
      for (const [origin, delta, min, max] of [[p.x, dx, w.x, w.x + w.w], [p.y, dy, w.y, w.y + w.h]]) {
        if (Math.abs(delta) < 1e-9) { if (origin < min || origin > max) return false; continue; }
        const a = (min - origin) / delta, b = (max - origin) / delta;
        lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
        if (lo > hi) return false;
      }
      return true;
    })) { bd = d; best = it; }
  }
  return best;
}
function tapSlot(i) {
  if (i === input.slot && heldIsConsumable()) input.use = true; // 이미 선택한 소모품 칸을 다시 누르면 사용
  else input.slot = i;
}

function slotRects() {
  const w = touchMode ? 84 : 104, h = touchMode ? 54 : 46, gap = 6;
  const total = slotsN * w + (slotsN - 1) * gap;
  const x0 = canvas.width / 2 - total / 2, y = canvas.height - 12 - h;
  return Array.from({ length: slotsN }, (_, i) => ({ x: x0 + i * (w + gap), y, w, h }));
}
function hitSlot(x, y) {
  const rs = slotRects();
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y - 6 && y <= r.y + r.h + 6) return i;
  }
  return -1;
}

/* ---------------- 키보드 / 마우스 ---------------- */
const keys = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const chatInput = $('chatinput');
let typing = false;

function addChat(name, msg) {
  const log = $('chatlog');
  const d = document.createElement('div');
  const b = document.createElement('b'); b.textContent = name + ': ';
  const t = document.createElement('span'); t.textContent = msg;
  d.append(b, t); log.appendChild(d);
  while (log.children.length > 8) log.firstChild.remove();
  setTimeout(() => d.classList.add('old'), 12000);
  setTimeout(() => d.remove(), 12600);
}

function releaseInputs() {
  keyState.up = keyState.down = keyState.left = keyState.right = false;
  input.shoot = false;
}
function openChat() {
  typing = true;
  releaseInputs();
  chatInput.style.display = 'block'; $('chathint').style.display = 'none';
  chatInput.value = ''; chatInput.focus();
}
function closeChat(send) {
  const text = chatInput.value.trim();
  typing = false;
  if (send && text && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'chat', msg: text }));
  chatInput.style.display = 'none'; $('chathint').style.display = 'block';
  chatInput.blur();
}
chatInput.addEventListener('blur', () => { if (typing && touchMode) closeChat(true); });
$('chatbtn').onclick = () => { if (!myId) return; if (typing) closeChat(true); else openChat(); };
$('fsbtn').onclick = () => {
  const el = document.documentElement;
  try {
    const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    Promise.resolve(p).then(() => { try { screen.orientation.lock('landscape'); } catch (e) {} }).catch(() => {});
  } catch (e) {}
};

addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT' && e.target !== chatInput) return; // 닉네임 입력 중
  ac();
  if (typing) {
    if (e.key === 'Enter') { closeChat(true); e.preventDefault(); }
    else if (e.key === 'Escape') { closeChat(false); e.preventDefault(); }
    return;
  }
  if (e.key === 'Enter' && myId) { openChat(); e.preventDefault(); return; }
  if (!myId) return;
  if (e.code.startsWith('Digit')) {
    const i = parseInt(e.code.slice(5), 10) - 1;
    if (i >= 0 && i < slotsN) input.slot = i;
    return;
  }
  if (!e.repeat) {
    if (e.code === 'KeyR') { input.reload = true; return; }
    if (e.code === 'KeyE') { input.pick = true; return; }
    if (e.code === 'KeyQ') { input.drop = true; return; }
    if (e.code === 'KeyF') { input.use = true; return; }
  }
  if (keys[e.code]) { keyState[keys[e.code]] = true; e.preventDefault(); }
});
addEventListener('keyup', (e) => { if (keys[e.code]) keyState[keys[e.code]] = false; });
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', (e) => {
  ac();
  if (e.button !== 0 || typing) return;
  const si = hitSlot(e.clientX, e.clientY);
  if (si >= 0) { tapSlot(si); return; }
  if (heldIsGun()) input.shoot = true;
  else if (heldIsConsumable()) input.use = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) input.shoot = false; });
canvas.addEventListener('wheel', (e) => {
  if (!myId || typing) return;
  input.slot = (input.slot + (e.deltaY > 0 ? 1 : -1) + slotsN) % slotsN;
}, { passive: true });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('blur', () => { releaseInputs(); stick.move = null; stick.aim = null; });

/* ---------------- 터치 조작 ---------------- */
const STICK_R = 58;
const stick = { move: null, aim: null }; // { id, ox, oy, x, y }
const btnFlash = {};

function touchButtons() {
  const W = canvas.width, H = canvas.height, x = W - 44;
  const list = [];
  if (heldIsGun()) list.push({ id: 'reload', x, y: H * 0.42, r: 27, label: '장전' });
  else if (heldIsConsumable()) list.push({ id: 'use', x, y: H * 0.42, r: 27, label: '사용' });
  if (nearestGround()) list.push({ id: 'pick', x, y: H * 0.58, r: 27, label: '줍기' });
  if (heldEntry()) list.push({ id: 'drop', x, y: H * 0.74, r: 22, label: '버리기' });
  return list;
}
function hitBtn(x, y) {
  for (const b of touchButtons()) if (Math.hypot(x - b.x, y - b.y) <= b.r + 8) return b.id;
  return null;
}
function pressBtn(id) {
  if (id === 'reload') input.reload = true;
  else if (id === 'use') input.use = true;
  else if (id === 'pick') input.pick = true;
  else if (id === 'drop') input.drop = true;
  btnFlash[id] = performance.now();
}
function stickVec(s) {
  const dx = (s.x - s.ox) / STICK_R, dy = (s.y - s.oy) / STICK_R;
  return { dx, dy, len: Math.hypot(dx, dy) };
}

canvas.addEventListener('touchstart', (e) => {
  e.preventDefault(); ac();
  for (const t of e.changedTouches) {
    const x = t.clientX, y = t.clientY;
    const si = hitSlot(x, y);
    if (si >= 0) { tapSlot(si); continue; }
    const b = hitBtn(x, y);
    if (b) { pressBtn(b); continue; }
    if (x < canvas.width * 0.5) { if (!stick.move) stick.move = { id: t.identifier, ox: x, oy: y, x, y }; }
    else if (!stick.aim) stick.aim = { id: t.identifier, ox: x, oy: y, x, y };
  }
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    for (const s of [stick.move, stick.aim]) {
      if (s && s.id === t.identifier) { s.x = t.clientX; s.y = t.clientY; }
    }
  }
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) {
    if (stick.move && stick.move.id === t.identifier) stick.move = null;
    if (stick.aim && stick.aim.id === t.identifier) { stick.aim = null; input.shoot = false; }
  }
}
canvas.addEventListener('touchend', (e) => { e.preventDefault(); endTouch(e); }, { passive: false });
canvas.addEventListener('touchcancel', (e) => { e.preventDefault(); endTouch(e); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

/* ---------------- 서버로 입력 전송 (30Hz) ---------------- */
setInterval(() => {
  if (!ws || ws.readyState !== 1) return;
  let mx = 0, my = 0;
  if (stick.move && !typing) {
    const v = stickVec(stick.move);
    if (v.len > 0.15) { const k = Math.min(1, v.len) / v.len; mx = v.dx * k; my = v.dy * k; }
  } else if (!typing) {
    mx = (keyState.right ? 1 : 0) - (keyState.left ? 1 : 0);
    my = (keyState.down ? 1 : 0) - (keyState.up ? 1 : 0);
    if (mx && my) { mx *= Math.SQRT1_2; my *= Math.SQRT1_2; }
  }
  if (touchMode) {
    if (stick.aim) {
      const v = stickVec(stick.aim);
      if (v.len > 0.2) input.angle = Math.atan2(v.dy, v.dx);
      input.shoot = v.len > 0.45 && heldIsGun();
    } else input.shoot = false;
  } else {
    // 플레이어는 항상 화면 중앙이므로 중앙→마우스 방향이 조준 방향
    input.angle = Math.atan2(mouse.y - canvas.height / 2, mouse.x - canvas.width / 2);
  }
  input.mx = mx; input.my = my;
  ws.send(JSON.stringify({ t: 'input', ...input }));
  input.reload = input.use = input.pick = input.drop = false; // 한 번만 전송
}, 1000 / 30);

/* ---------------- 그리기 도우미 ---------------- */
// 무기 본체를 (0,0) 중심, +x 방향으로 그림 (아이콘과 손에 든 모습이 공유)
// Geometric prop silhouettes, shared by ground, inventory, held items and projectiles.
function drawProp(shape, color, length) {
  ctx.save(); const s = length / 44; ctx.scale(s,s);
  const rect = (x,y,w,h,col=color) => {ctx.fillStyle=col;ctx.fillRect(x,y,w,h);};
  const poly = (pts,col=color) => {ctx.fillStyle=col;ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill();};
  const oval = (x,y,rx,ry,col=color) => {ctx.fillStyle=col;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();};
  const line = (pts,w,col=color) => {ctx.strokeStyle=col;ctx.lineWidth=w;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();};
  const dark='#26313c', steel='#aebbc8', wood='#805c39';
  switch(shape) {
    case 'bonk': rect(-22,-2.5,40,5,wood); rect(5,-12,17,24); rect(8,-12,3,24,'#e7b53e'); rect(19,-12,3,24,dark); break;
    case 'slipper': oval(0,0,22,9); line([[-7,-8],[3,0],[-7,8]],4,dark); rect(16,-4,3,8,'#f4b5cc'); break;
    case 'chicken': oval(-4,0,13,7); line([[4,0],[12,-4],[17,-6]],7); oval(17,-7,5,4); poly([[21,-9],[27,-6],[21,-4]],'#f28c28'); rect(17,-10,2,2,dark); line([[-13,5],[-19,10]],3,'#f28c28'); break;
    case 'banana': line([[-21,-6],[-12,4],[0,8],[13,4],[20,-8]],8,'#b48a21'); line([[-20,-8],[-11,2],[0,5],[12,2],[19,-9]],6); rect(18,-12,4,5,wood); break;
    case 'amongus': rect(-15,-10,11,19,'#a22a41'); oval(0,-2,16,12); rect(-11,5,9,9); rect(5,5,9,9); oval(9,-5,12,6,'#b9edff'); oval(11,-7,6,2,'#fff'); break;
    case 'ohio': rect(-22,-8,34,16,dark); rect(8,-11,10,22); poly([[18,-13],[22,-8],[22,8],[18,13]],'#d5f78b'); rect(-15,8,7,8,steel); rect(-13,-3,23,6); break;
    case 'rock': poly([[-21,-3],[-12,-13],[5,-11],[19,-4],[21,7],[4,13],[-15,9]],'#91959b'); poly([[-12,-13],[5,-11],[12,2],[-5,5]],'#c1c4c7'); break;
    case 'cola': rect(-16,-10,23,20,'#d63545'); rect(-16,-11,23,4,steel); rect(7,-5,11,10,dark); rect(17,-3,5,6,steel); rect(-12,-2,13,5,'#f5f5f5'); rect(-7,10,7,7,dark); break;
    case 'keyboard': rect(-22,-11,44,22,dark); for(let i=0;i<8;i++)for(let j=0;j<3;j++)rect(-19+i*5,-8+j*5,3.7,3.4,j===2?color:'#c3cbd6'); rect(-6,7,18,2.5,color); break;
    case 'fish': oval(0,0,16,9); poly([[-12,0],[-23,-11],[-23,11]]); poly([[-5,-7],[2,-13],[9,-7]],'#6d9db1'); oval(11,-2,2.5,2.5,'#fff'); oval(12,-2,1,1,dark); line([[-4,-5],[-1,0],[-4,5]],1.5,'#e0f2fe'); break;
    case 'chair': line([[-20,-11],[-6,0],[18,0],[22,12]],4,steel); line([[-6,0],[-17,12]],4,steel); rect(-22,-14,8,21,color); rect(-7,-4,25,7,color); break;
    case 'sign': rect(-22,-2.5,30,5,steel); poly([[5,-12],[16,-12],[23,-5],[23,5],[16,12],[5,12],[-2,5],[-2,-5]],'#f0f0f0'); poly([[6,-10],[15,-10],[21,-4],[21,4],[15,10],[6,10],[0,4],[0,-4]]); rect(4,-1.5,13,3,'#fff'); break;
    case 'spoon': rect(-22,-2,28,4,steel); oval(12,0,11,7); oval(12,0,7,4,'#a7b7cc'); break;
    case 'broom': case 'brush': rect(-22,-2,34,4,wood); rect(5,-6,5,12,steel); rect(10,-10,12,20); for(let i=-8;i<=8;i+=4)line([[11,i],[23,i]],1.5,wood); break;
    case 'noodle': line([[-21,0],[-10,-2],[4,2],[21,0]],10); line([[-18,-3],[4,-1],[18,-3]],2,'#ffd6e7'); break;
    case 'guitar': oval(-9,0,14,12); oval(-1,0,9,9); rect(0,-3,18,6,wood); rect(17,-6,7,12,steel); rect(-15,-5,6,10,dark); line([[-14,0],[22,0]],1.5,'#f5f5f5'); break;
    case 'brick': rect(-20,-11,40,22); rect(-19,-10,38,4,'#d9866d'); for(let x=-12;x<=12;x+=12)rect(x-3,-2,6,4,'#72392e'); break;
    case 'cone': rect(-21,-13,7,26,dark); poly([[-14,-11],[22,-2],[22,2],[-14,11]]); poly([[-5,-8],[2,-6],[2,6],[-5,8]],'#fff'); break;
    case 'spear': rect(-23,-2,36,4,steel); poly([[8,-7],[25,0],[8,7]]); break;
    case 'axe': rect(-22,-2.5,38,5,wood); poly([[7,-14],[21,-10],[22,10],[7,14],[11,0]],color); line([[21,-10],[22,10]],2,'#eff6ff'); break;
    case 'toaster': rect(-19,-12,38,24,steel); rect(-14,-8,28,5,dark); rect(-14,3,28,5,dark); rect(19,-5,4,10,'#e5a967'); rect(-11,12,7,5,dark); break;
    case 'watergun': rect(-21,-7,30,14); oval(-10,-9,10,7,'#f0d33c'); rect(9,-4,13,8,'#e2f5ff'); rect(-9,7,7,9,'#2464aa'); break;
    case 'pizza': poly([[-20,-13],[-20,13],[22,0]],'#e0a34a'); poly([[-15,-10],[-15,10],[18,0]],'#f6dd77'); for(const [x,y] of [[-9,-5],[-9,5],[1,0]])oval(x,y,3,3,'#b94a32'); break;
    case 'duck': oval(-4,3,16,10); oval(9,-8,9,8); poly([[15,-9],[25,-5],[15,-2]],'#f18b2b'); oval(11,-10,1.8,1.8,dark); break;
    case 'soap': rect(-21,-10,42,20,'#8acdbd'); rect(-17,-8,34,14,color); line([[-13,-4],[13,-4]],2,'#e0fff6'); break;
    case 'remote': rect(-22,-9,44,18,dark); rect(14,-9,8,18,color); for(let i=0;i<5;i++)for(let j=0;j<2;j++)rect(-17+i*6,-5+j*6,4,4,steel); break;
    default: rect(-21,-6,42,12,dark); rect(-15,-3,31,6,color); rect(14,-8,8,16,steel); break;
  }
  ctx.restore();
}
function drawGunBody(w, wi) {
  const L = wi.len, Wd = wi.wid, h = L / 2;
  ctx.lineCap = 'round';
  if (wi.style === 'meme' || wi.shape === 'spear' || wi.shape === 'axe') {
    drawProp(wi.shape || w, wi.col, L);
    return;
  }
  if (wi.style === 'energy') {
    ctx.fillStyle = '#303647'; ctx.fillRect(-h, -Wd / 2 - 1, L, Wd + 2);
    ctx.fillStyle = wi.col; ctx.fillRect(-h + 5, -2, L - 7, 4);
    ctx.fillRect(h - 5, -Wd / 2 - 2, 5, Wd + 4);
    if (w === 'nova' || w === 'plasma') { ctx.fillStyle='#8492a6'; ctx.fillRect(-h+5,-Wd/2-4,12,Wd+8); ctx.fillStyle=wi.col; ctx.fillRect(h-11,-Wd/2-4,3,Wd+8); }
    else if (w === 'needle' || w === 'burstlaser') { ctx.fillStyle=wi.col; for(const o of [-5,5])ctx.fillRect(h-12,o-1,L/4,2); }
    else {ctx.fillStyle='#68768c';ctx.fillRect(-h+5,Wd/2,8,9);}
    return;
  }
  if (w === 'scythe' || w === 'hammer') {
    ctx.fillStyle = '#545a70'; ctx.fillRect(-h, -2.5, L, 5);
    ctx.fillStyle = wi.col;
    if (w === 'hammer') ctx.fillRect(h - 15, -11, 16, 22);
    else { ctx.beginPath(); ctx.moveTo(h - 3, -2); ctx.quadraticCurveTo(h + 9, -18, h - 15, -22); ctx.quadraticCurveTo(h - 1, -13, h - 5, 1); ctx.fill(); }
    return;
  }
  switch (w) {
    case 'bat':
      ctx.fillStyle = wi.col;
      ctx.beginPath(); ctx.moveTo(-h, -2); ctx.lineTo(h, -Wd / 2); ctx.lineTo(h, Wd / 2); ctx.lineTo(-h, 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6e4b2a'; ctx.fillRect(-h - 2, -2.5, 6, 5); break;
    case 'crossbow':
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h, -2, L, 4);
      ctx.strokeStyle = wi.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(h - 6, 0, 10, -1.2, 1.2); ctx.stroke(); break;
    case 'boomerang':
      ctx.strokeStyle = wi.col; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(0, 4); ctx.lineTo(10, -6); ctx.stroke(); break;
    case 'shuriken':
      ctx.fillStyle = wi.col; ctx.beginPath();
      for(let i=0;i<8;i++){const a=i*Math.PI/4,r=i%2?3.5:11;const x=Math.cos(a)*r,y=Math.sin(a)*r;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.fill();
      ctx.fillStyle='#26313c';ctx.fillRect(-1.5,-1.5,3,3);break;
    case 'knives':
      ctx.fillStyle='#53606d';ctx.fillRect(-10,-2.5,7,5);
      ctx.fillStyle=wi.col;ctx.beginPath();ctx.moveTo(-3,-4);ctx.lineTo(12,0);ctx.lineTo(-3,4);ctx.closePath();ctx.fill();break;
    case 'knife':
      ctx.fillStyle = '#6e4b2a'; ctx.fillRect(-h, -2.5, 9, 5);
      ctx.fillStyle = '#d0d7de'; ctx.beginPath(); ctx.moveTo(-h + 9, -4); ctx.lineTo(h, 0); ctx.lineTo(-h + 9, 4); ctx.closePath(); ctx.fill(); break;
    case 'katana':
      ctx.fillStyle = '#21262d'; ctx.fillRect(-h, -2.5, 11, 5);
      ctx.fillStyle = '#e3b341'; ctx.fillRect(-h + 11, -5, 3, 10);
      ctx.fillStyle = '#e6edf3'; ctx.fillRect(-h + 14, -1.5, L - 14, 3); break;
    case 'pan':
      ctx.fillStyle = '#484f58'; ctx.fillRect(-h, -2.5, L * 0.55, 5);
      ctx.fillStyle = '#6e7681'; ctx.beginPath(); ctx.arc(h - 9, 0, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#30363d'; ctx.beginPath(); ctx.arc(h - 9, 0, 6.5, 0, Math.PI * 2); ctx.fill(); break;
    case 'chainsaw':
      ctx.fillStyle = wi.col; ctx.fillRect(-h, -Wd / 2, 14, Wd);
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h + 14, -3, L - 14, 6);
      ctx.strokeStyle = '#21262d'; ctx.lineWidth = 2; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(-h + 14, -3); ctx.lineTo(h, -3); ctx.moveTo(-h + 14, 3); ctx.lineTo(h, 3); ctx.stroke(); ctx.setLineDash([]); break;
    case 'flame':
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h + 6, -2.5, L - 6, 5);
      ctx.fillStyle = '#da3633'; ctx.fillRect(-h, -Wd / 2 - 1, 12, Wd + 2);
      ctx.fillStyle = wi.col; ctx.beginPath(); ctx.arc(h + 1, 0, 3.5, 0, Math.PI * 2); ctx.fill(); break;
    case 'minigun':
      ctx.fillStyle = '#6e7681'; ctx.fillRect(-h, -Wd / 2, 12, Wd);
      ctx.fillStyle = '#8b949e';
      for (const o of [-4, 0, 4]) ctx.fillRect(-h + 12, o - 1.2, L - 12, 2.4);
      ctx.fillStyle = wi.col; ctx.fillRect(h - 4, -5.5, 4, 11); break;
    case 'glauncher':
      ctx.fillStyle = '#8b949e'; ctx.fillRect(-h, -Wd / 2, L, Wd);
      ctx.fillStyle = wi.col; ctx.fillRect(h - 9, -Wd / 2 - 1, 9, Wd + 2); break;
    case 'railgun':
      ctx.fillStyle = '#6e7681'; ctx.fillRect(-h, -Wd / 2, L, Wd);
      ctx.fillStyle = wi.col; ctx.fillRect(-h + 6, -1.5, L - 8, 3); ctx.fillRect(h - 5, -Wd / 2 - 1, 5, Wd + 2); break;
    default:
      const short = ['pistol','revolver','deagle','taser','uzi'].includes(w);
      ctx.fillStyle = '#a5afbd'; ctx.fillRect(-h + (short?0:5), -Wd / 2, L * (short?0.83:0.65), Wd);
      ctx.fillStyle = '#596574'; ctx.fillRect(h- L*0.35,-2,L*0.35,4);
      ctx.fillStyle = wi.col; ctx.fillRect(h-5,-Wd/2,5,Wd);
      ctx.fillStyle = '#6e7681'; ctx.fillRect(-h + (short?2:9), Wd / 2, 6, Wd * 0.9 + 2);
      if (!short) { ctx.fillStyle='#627184';ctx.fillRect(-h,-Wd/2-1,7,Wd+2); }
      if (['rifle','ak47','smg','lmg'].includes(w)) {ctx.fillStyle='#3c4653';ctx.fillRect(-1,Wd/2,6,8);}
      if (['sniper','dmr','antimat'].includes(w)) {ctx.fillStyle='#c9d1d9';ctx.fillRect(-4,-Wd/2-5,12,3);}
      if (['shotgun','sawedoff','autoshotgun'].includes(w)) {ctx.fillStyle=wi.col;ctx.fillRect(0,2,h,3);}

  }
}

// 현재 좌표계의 원점(0,0)을 중심으로 아이템 아이콘을 그림
function drawIcon(kind, w, s) {
  ctx.save(); ctx.scale(s, s);
  if (kind === 'gun') {
    drawGunBody(w, weapons[w] || { len: 24, wid: 6, col: '#ffd33d' });
  } else if (kind === 'medkit') {
    ctx.fillStyle = '#f0f6fc'; ctx.fillRect(-10, -8, 20, 16);
    ctx.fillStyle = '#f85149'; ctx.fillRect(-2.5, -6, 5, 12); ctx.fillRect(-6, -2.5, 12, 5);
  } else if (kind === 'mine') {
    ctx.fillStyle = '#484f58'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f85149'; ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6e7681'; ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9); ctx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); ctx.stroke(); }
  } else if (kind === 'grenade') {
    ctx.fillStyle = '#3d6b35'; ctx.beginPath(); ctx.arc(0, 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8b949e'; ctx.fillRect(-3, -9, 6, 4);
    ctx.strokeStyle = '#c9d1d9'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(5, -8, 3.5, 0, Math.PI * 2); ctx.stroke();
  } else if (kind === 'smoke') {
    ctx.fillStyle = '#6e7681'; ctx.fillRect(-5, -6, 10, 14);
    ctx.fillStyle = '#c9d1d9'; ctx.fillRect(-5, -9, 10, 4);
    ctx.fillStyle = 'rgba(201,209,217,.7)';
    ctx.beginPath(); ctx.arc(-2, -13, 3.5, 0, Math.PI * 2); ctx.arc(3, -15, 3, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'molotov') {
    ctx.fillStyle = '#3d6b35'; ctx.fillRect(-5, -4, 10, 13);
    ctx.fillStyle = '#56d364'; ctx.fillRect(-2.5, -9, 5, 6);
    ctx.fillStyle = '#ff9f43'; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(-4, -10); ctx.lineTo(4, -10); ctx.closePath(); ctx.fill();
  } else if (kind === 'flash') {
    ctx.fillStyle = '#6e7681'; ctx.fillRect(-5, -8, 10, 16);
    ctx.fillStyle = '#f0f6fc'; ctx.fillRect(-5, -8, 10, 4);
    ctx.fillStyle = '#e3b341'; ctx.fillRect(-5, 0, 10, 3);
  } else if (kind === 'dynamite') {
    ctx.fillStyle = '#da3633';
    for (const o of [-6, 0, 6]) ctx.fillRect(o - 2.5, -9, 5, 18);
    ctx.fillStyle = '#e3b341'; ctx.fillRect(-8, -2, 16, 3);
  } else { // drink
    ctx.fillStyle = '#d29922'; ctx.fillRect(-5, -9, 10, 18);
    ctx.fillStyle = '#3d2e00'; ctx.fillRect(-5, -9, 10, 3);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(1.5, -5); ctx.lineTo(-3, 1); ctx.lineTo(0, 1); ctx.lineTo(-1.5, 6); ctx.lineTo(3, -1); ctx.lineTo(0, -1); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function itemColor(kind, w) {
  if (kind === 'medkit') return '#3fb950';
  if (kind === 'drink') return '#e3b341';
  if (kind === 'mine') return '#ff7b72';
  if (kind === 'grenade') return '#56d364';
  if (kind === 'smoke') return '#a5b1c2';
  if (kind === 'molotov') return '#ff9f43';
  if (kind === 'flash') return '#f0f6fc';
  if (kind === 'dynamite') return '#da3633';
  return (weapons[w] && weapons[w].col) || '#58a6ff';
}
function outlinedText(text, x, y) {
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(text, x, y);
  ctx.fillStyle = '#e6edf3'; ctx.fillText(text, x, y);
}

/* ---------------- 렌더 ---------------- */
let lastFrame = performance.now();

function draw() {
  requestAnimationFrame(draw);
  const nowT = performance.now();
  const fdt = Math.min(0.05, (nowT - lastFrame) / 1000);
  lastFrame = nowT;

  const k = Math.min(1, (nowT - lastStateAt) / 33);
  for (const p of players) {
    const o = prev.get(p.id);
    p.rx = o ? o.x + (p.x - o.x) * k : p.x;
    p.ry = o ? o.y + (p.y - o.y) * k : p.y;
  }
  const meP = players.find((p) => p.id === myId);
  const vw = canvas.width / scale, vh = canvas.height / scale;
  const camX = (meP ? meP.rx : world.W / 2) - vw / 2;
  const camY = (meP ? meP.ry : world.H / 2) - vh / 2;
  const fs = Math.max(11, Math.round(12 / scale)); // 화면에서 항상 12px 정도로 보이는 월드 글자 크기

  // 효과 갱신
  shake = Math.max(0, shake - 40 * fdt);
  damageFlash = Math.max(0, damageFlash - fdt);
  hitMarker = Math.max(0, hitMarker - fdt);
  killMarker = Math.max(0, killMarker - fdt);
  for (let i = particles.length - 1; i >= 0; i--) {
    const q = particles[i];
    q.life -= fdt; q.x += q.vx * fdt; q.y += q.vy * fdt; q.vx *= 0.92; q.vy *= 0.92;
    if (q.life <= 0) particles.splice(i, 1);
  }
  for (let i = flashes.length - 1; i >= 0; i--) { flashes[i].life -= fdt; if (flashes[i].life <= 0) flashes.splice(i, 1); }
  for (let i = rings.length - 1; i >= 0; i--) { rings[i].life -= fdt; if (rings[i].life <= 0) rings.splice(i, 1); }
  for (let i = arcs.length - 1; i >= 0; i--) { arcs[i].life -= fdt; if (arcs[i].life <= 0) arcs.splice(i, 1); }

  ctx.fillStyle = '#0e1117'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(scale, scale);
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.translate(-camX + sx, -camY + sy);

  ctx.fillStyle = '#12171f'; ctx.fillRect(0, 0, world.W, world.H);
  ctx.strokeStyle = '#1b2230'; ctx.lineWidth = 1;
  for (let x = Math.max(0,Math.floor(camX/50)*50); x <= Math.min(world.W,camX+vw+50); x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, world.H); ctx.stroke(); }
  for (let y = Math.max(0,Math.floor(camY/50)*50); y <= Math.min(world.H,camY+vh+50); y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(world.W, y); ctx.stroke(); }
  ctx.strokeStyle = '#30363d'; ctx.lineWidth = 4; ctx.strokeRect(0, 0, world.W, world.H);

  for (const w of world.walls) {
    if(w.x+w.w<camX-20 || w.x>camX+vw+20 || w.y+w.h<camY-20 || w.y>camY+vh+20) continue;
    ctx.fillStyle=w.outer?'#505c6c':'#35414e'; ctx.fillRect(w.x,w.y,w.w,w.h);
    ctx.strokeStyle=w.outer?'#8391a4':'#4b5969';ctx.lineWidth=w.outer?3:1.5;ctx.strokeRect(w.x+1,w.y+1,w.w-2,w.h-2);
  }

  // Ground loot: only the weapon or item silhouette; no marker circles or labels.
  for (const it of items) {
    const [id, kind, x, y, w] = it;
    if (x < camX-80 || x > camX+vw+80 || y < camY-80 || y > camY+vh+80) continue;
    const remaining = lootRemaining(it, nowT);
    if (remaining <= 0) continue;
    ctx.save(); ctx.translate(x,y);
    if (remaining <= 8) ctx.globalAlpha = 0.4 + 0.6*(0.5+0.5*Math.sin(nowT/100));
    ctx.shadowColor='rgba(0,0,0,.9)'; ctx.shadowBlur=3; ctx.shadowOffsetY=2;
    drawIcon(kind,w,kind==='gun'?1.12:1.2);
    ctx.restore();
  }

  // 설치된 지뢰 (무장되면 빨간 불이 깜빡임)
  for (const m of mines) {
    ctx.save(); ctx.translate(m[0], m[1]);
    ctx.fillStyle = '#21262d'; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#484f58'; ctx.lineWidth = 2; ctx.stroke();
    const on = m[2] ? (Math.floor(nowT / 300) % 2 === 0) : (Math.floor(nowT / 90) % 2 === 0);
    ctx.fillStyle = on ? '#f85149' : '#5c1f1c';
    ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // 날아가는 수류탄 / 연막탄
  for (const g of gren) {
    ctx.save(); ctx.translate(g[0], g[1]);
    drawIcon(g[2], '', 0.8);
    ctx.restore();
  }

  // 조준선(터치): 조준 스틱을 잡고 있을 때 방향 표시
  if (touchMode && stick.aim && meP && meP.alive) {
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.moveTo(meP.rx, meP.ry);
    ctx.lineTo(meP.rx + Math.cos(input.angle) * 420, meP.ry + Math.sin(input.angle) * 420); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 총알
  const BR = { rocket: 6, glauncher: 6, sniper: 4.5, antimat: 6, railgun: 4.5, shotgun: 2.5, sawedoff: 2.5, autoshotgun: 2.5, ball: 5.5 };
  for (const b of bullets) {
    const key = b[2];
    const visual = weapons[key];
    if (visual && visual.style === 'meme') {
      ctx.save(); ctx.translate(b[0], b[1]); ctx.rotate(nowT / 160);
      drawProp(visual.shape || key, visual.col, key === 'amongus' ? 24 : 19);
      ctx.restore(); continue;
    }
    if (visual && visual.style === 'energy') {
      ctx.save(); ctx.translate(b[0], b[1]);
      ctx.fillStyle = visual.col; ctx.globalAlpha = 0.25;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore(); continue;
    }
    if (key === 'boomerang') { // 회전하는 부메랑
      ctx.save(); ctx.translate(b[0], b[1]); ctx.rotate(nowT / 60);
      ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(0, 0); ctx.lineTo(10, -10); ctx.stroke();
      ctx.restore();
      continue;
    }
    if (key === 'shuriken' || key === 'knives') { // 회전하는 표창/단검
      ctx.save(); ctx.translate(b[0], b[1]); ctx.rotate(nowT / 45);
      ctx.strokeStyle = '#e6edf3'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.moveTo(0, -6); ctx.lineTo(0, 6); ctx.stroke();
      ctx.restore();
      continue;
    }
    if (key === 'flame') {
      ctx.globalAlpha = 0.55; ctx.fillStyle = Math.random() < 0.5 ? '#ff9f43' : '#f85149';
      ctx.beginPath(); ctx.arc(b[0], b[1], 5 + Math.random() * 5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      continue;
    }
    const wi = weapons[key];
    ctx.fillStyle = (wi && wi.col) || '#ffd33d';
    const r = BR[key] || 3.5;
    ctx.beginPath(); ctx.arc(b[0], b[1], r, 0, Math.PI * 2); ctx.fill();
    if (key === 'rocket' || key === 'glauncher') { ctx.strokeStyle = '#ffd33d'; ctx.lineWidth = 2; ctx.stroke(); }
    if (key === 'ball') { ctx.strokeStyle = '#f85149'; ctx.lineWidth = 1.5; ctx.stroke(); }
    if (key === 'railgun') { ctx.strokeStyle = 'rgba(57,197,207,.5)'; ctx.lineWidth = 6; ctx.stroke(); }
  }

  // 플레이어
  for (const p of players) {
    if (!p.alive) continue;
    const mine = p.id === myId;
    if (p.bst) {
      ctx.strokeStyle = 'rgba(227,179,65,.8)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.rx, p.ry, world.playerR + 5 + Math.sin(nowT / 100) * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.u) { // 소모품 사용 중
      ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]); ctx.lineDashOffset = -nowT / 40;
      ctx.beginPath(); ctx.arc(p.rx, p.ry, world.playerR + 10, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (p.st) { // 스턴 상태
      ctx.strokeStyle = Math.floor(nowT / 70) % 2 ? '#e3f542' : '#ffffff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.rx, p.ry, world.playerR + 7, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.save(); ctx.translate(p.rx, p.ry); ctx.rotate(p.a);
    const wi = weapons[p.h];
    if (wi) { // 들고 있는 무기
      ctx.save(); ctx.translate(wi.len / 2 + 2, 0); drawGunBody(p.h, wi); ctx.restore();
    } else if (ITEM_NAME[p.h]) {
      ctx.translate(22, 0); ctx.rotate(-p.a); drawIcon(p.h, '', 0.8);
    } else { // 맨손
      ctx.fillStyle = mine ? '#79b8ff' : '#ff938c';
      ctx.beginPath(); ctx.arc(15, -9, 4.5, 0, Math.PI * 2); ctx.arc(15, 9, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = mine ? '#2f81f7' : '#f85149';
    ctx.beginPath(); ctx.arc(p.rx, p.ry, world.playerR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000a'; ctx.fillRect(p.rx - 20, p.ry - 30, 40, 5);
    ctx.fillStyle = p.hp > 50 ? '#3fb950' : p.hp > 25 ? '#d29922' : '#f85149';
    ctx.fillRect(p.rx - 20, p.ry - 30, 40 * (p.hp / 100), 5);
    ctx.fillStyle = '#e6edf3'; ctx.font = `${fs}px system-ui`; ctx.textAlign = 'center';
    ctx.fillText(p.name, p.rx, p.ry - 36);
  }

  // 화염병 불바다
  for (const f of fires) {
    const [x, y, r, a] = f;
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(255,190,70,${0.75 * a})`);
    g.addColorStop(0.7, `rgba(240,100,40,${0.5 * a})`);
    g.addColorStop(1, 'rgba(240,80,40,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(255,220,120,${0.7 * a})`;
    for (let i = 0; i < 5; i++) {
      const aa = nowT / 300 + i * 1.26, rr = r * (0.25 + 0.55 * ((i * 37 % 10) / 10));
      ctx.beginPath(); ctx.arc(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr, 4 + (i % 3) * 2, 0, Math.PI * 2); ctx.fill();
    }
  }
  // 연막: 안에 있는 것들을 가린다 (내 위치만 작은 점으로 표시)
  for (const s of smokes) {
    const [x, y, r, a] = s;
    if (r <= 0) continue;
    const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
    g.addColorStop(0, `rgba(170,178,189,${0.96 * a})`);
    g.addColorStop(0.75, `rgba(150,158,170,${0.9 * a})`);
    g.addColorStop(1, 'rgba(150,158,170,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  if (smokes.length && meP && meP.alive) {
    ctx.fillStyle = '#2f81f7'; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(meP.rx, meP.ry, world.playerR * 0.7, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // 총구 화염
  for (const f of flashes) {
    ctx.fillStyle = `rgba(255,220,120,${Math.min(1, f.life / 0.06)})`;
    ctx.beginPath(); ctx.arc(f.x, f.y, 9, 0, Math.PI * 2); ctx.fill();
  }
  // 방망이 스윙 궤적
  for (const s of arcs) {
    const prog = 1 - s.life / s.max;
    ctx.save(); ctx.globalAlpha = 0.85 * (1 - prog); ctx.strokeStyle = s.color || '#f0f6fc'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, s.a - s.w, s.a - s.w + 2 * s.w * Math.min(1, prog * 1.6)); ctx.stroke(); ctx.restore();
  }
  // 폭발 링
  for (const r of rings) {
    const prog = 1 - r.life / r.max, a = 1 - prog;
    ctx.fillStyle = `rgba(255,150,50,${a * 0.35})`;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * prog, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = r.color || '#ffd278'; ctx.lineWidth = 6 * a + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * prog, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  // 파티클
  for (const q of particles) {
    ctx.globalAlpha = Math.max(0, q.life / q.max);
    ctx.fillStyle = q.color;
    ctx.fillRect(q.x - 2, q.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // 피격 시 붉은 화면
  if (damageFlash > 0) {
    const g = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, canvas.height * 0.25, canvas.width / 2, canvas.height / 2, canvas.height * 0.8);
    g.addColorStop(0, 'rgba(248,81,73,0)');
    g.addColorStop(1, `rgba(248,81,73,${Math.min(0.6, damageFlash * 1.4)})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // 히트마커 (마우스 위치, 터치에서는 화면 중앙)
  if (hitMarker > 0 && meP && meP.alive) {
    const hx = touchMode ? canvas.width / 2 : mouse.x, hy = touchMode ? canvas.height / 2 : mouse.y;
    ctx.strokeStyle = killMarker > 0 ? '#f85149' : '#fff';
    ctx.lineWidth = 2.5;
    const s = killMarker > 0 ? 12 : 8, g = 4;
    ctx.beginPath();
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.moveTo(hx + a * g, hy + b * g);
      ctx.lineTo(hx + a * s, hy + b * s);
    }
    ctx.stroke();
  }

  if (me.bl > 0) { // 섬광탄에 눈이 먼 상태
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, me.bl * 0.9)})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  drawHud(meP);
  if (touchMode) drawTouchUI();

  if (meP && !meP.alive) {
    ctx.fillStyle = '#0008'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff'; ctx.font = '28px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(`사망 — ${meP.rt.toFixed(1)}초 후 부활`, canvas.width / 2, canvas.height / 2);
    ctx.fillStyle = '#c9d1d9'; ctx.font = '15px system-ui';
    ctx.fillText('맨손으로 부활합니다. 바닥의 총과 아이템을 주워 싸우세요!', canvas.width / 2, canvas.height / 2 + 32);
  }
}

function drawHud(meP) {
  if (!meP) return;
  const rs = slotRects();
  const cx = canvas.width / 2, sy = rs[0].y;
  const held = heldEntry();
  const barW = touchMode ? 200 : 240;
  const hy = sy - 22;
  ctx.textAlign = 'center';

  // 체력바
  ctx.fillStyle = '#000a'; ctx.fillRect(cx - barW / 2, hy, barW, 12);
  ctx.fillStyle = meP.hp > 50 ? '#3fb950' : meP.hp > 25 ? '#d29922' : '#f85149';
  ctx.fillRect(cx - barW / 2, hy, barW * Math.max(0, meP.hp) / 100, 12);
  ctx.fillStyle = '#fff'; ctx.font = '11px system-ui';
  ctx.fillText(`HP ${Math.max(0, meP.hp)}`, cx, hy + 10);
  if (me.bst > 0) {
    ctx.textAlign = 'left'; ctx.fillStyle = '#e3b341'; ctx.font = '13px system-ui';
    ctx.fillText(`BOOST ${Math.ceil(me.bst)}s`, cx + barW / 2 + 8, hy + 11);
    ctx.textAlign = 'center';
  }

  // 들고 있는 것 상태 줄
  let line = '', col = '#e6edf3', frac = -1;
  if (me.use) { line = held === 'medkit' ? '치료 중...' : '마시는 중...'; col = '#3fb950'; frac = 1 - me.use.l / me.use.d; }
  else if (Array.isArray(held)) {
    const wi = weapons[held[0]] || { name: held[0], mag: 0 };
    const unit = held[0] === 'bat' ? '공' : '';
    if (me.rl > 0) { line = `${wi.name} 재장전 중...`; col = '#d29922'; frac = 1 - me.rl / (me.rd || 1); }
    else if (wi.melee) { line = `${wi.name}   근접`; }
    else { line = `${wi.name}   ${held[1]} / ${wi.mag}${unit}`; col = held[1] === 0 && held[0] !== 'bat' ? '#f85149' : '#e6edf3'; }
  } else if (typeof held === 'string' && ITEM_NAME[held]) {
    line = `${ITEM_NAME[held]} — ${ITEM_HINT[held]} (${touchMode ? '사용 버튼' : '클릭/F'})`;
  } else { line = '맨손 — 총을 주워서 싸우세요!'; col = '#8b949e'; }
  ctx.font = 'bold 17px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
  ctx.strokeText(line, cx, hy - 10); ctx.fillStyle = col; ctx.fillText(line, cx, hy - 10);
  if (frac >= 0) {
    ctx.fillStyle = '#000a'; ctx.fillRect(cx - 70, hy - 6, 140, 3);
    ctx.fillStyle = col; ctx.fillRect(cx - 70, hy - 6, 140 * Math.max(0, Math.min(1, frac)), 3);
  }

  // 줍기 힌트 (인벤토리가 가득 찼을 때)
  const g = nearestGround();
  if (g) {
    const nm = g[1] === 'gun' ? ((weapons[g[4]] && weapons[g[4]].name) || g[4]) : ITEM_NAME[g[1]];
    ctx.font = '14px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    const key = touchMode ? '줍기 버튼' : '[E]';
    const t = invFull() ? `${key} ${nm} 교체` : `${key} ${nm} 줍기`;
    ctx.strokeText(t, cx, hy - 36); ctx.fillStyle = '#58a6ff'; ctx.fillText(t, cx, hy - 36);
  }

  // 인벤토리 슬롯
  rs.forEach((r, i) => {
    const active = i === input.slot, e = me.inv[i];
    ctx.fillStyle = active ? 'rgba(47,129,247,.35)' : 'rgba(22,27,34,.82)';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = active ? '#2f81f7' : '#30363d'; ctx.lineWidth = 2;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#8b949e'; ctx.font = '11px system-ui'; ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), r.x + 6, r.y + 13);
    ctx.textAlign = 'center';
    if (e) {
      const isGun = Array.isArray(e);
      ctx.save(); ctx.translate(r.x + r.w - 22, r.y + 16); drawIcon(isGun ? 'gun' : e, isGun ? e[0] : '', 0.7); ctx.restore();
      ctx.fillStyle = active ? '#fff' : '#c9d1d9'; ctx.font = (touchMode ? 12 : 13) + 'px system-ui';
      ctx.fillText(isGun ? ((weapons[e[0]] && weapons[e[0]].name) || e[0]) : ITEM_NAME[e], r.x + r.w / 2, r.y + r.h * (isGun ? 0.62 : 0.72));
      if (isGun && !(weapons[e[0]] && weapons[e[0]].melee)) {
        ctx.fillStyle = e[1] === 0 && e[0] !== 'bat' ? '#f85149' : '#8b949e'; ctx.font = '10px system-ui';
        ctx.fillText(`${e[1]}/${(weapons[e[0]] && weapons[e[0]].mag) || ''}`, r.x + r.w / 2, r.y + r.h - 5);
      }
    } else {
      ctx.fillStyle = '#484f58'; ctx.font = '12px system-ui';
      ctx.fillText('비어있음', r.x + r.w / 2, r.y + r.h * 0.66);
    }
  });
}

function drawTouchUI() {
  const W = canvas.width, H = canvas.height;
  // 스틱 (잡고 있지 않을 때는 위치 안내용으로 흐리게 표시)
  const drawStick = (s, hx, hy) => {
    const ox = s ? s.ox : hx, oy = s ? s.oy : hy;
    ctx.fillStyle = s ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.04)';
    ctx.strokeStyle = s ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.14)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, STICK_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    let kx = ox, ky = oy;
    if (s) { const v = stickVec(s), k = Math.min(1, v.len) / (v.len || 1); kx = ox + v.dx * STICK_R * k; ky = oy + v.dy * STICK_R * k; }
    ctx.fillStyle = s ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.12)';
    ctx.beginPath(); ctx.arc(kx, ky, 26, 0, Math.PI * 2); ctx.fill();
  };
  drawStick(stick.move, 110, H - 130);
  drawStick(stick.aim, W - 140, H - 130);
  ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
  if (!stick.move) ctx.fillText('이동', 110, H - 130 + STICK_R + 14);
  if (!stick.aim) ctx.fillText('조준 + 발사', W - 140, H - 130 + STICK_R + 14);

  // 버튼
  for (const b of touchButtons()) {
    const pressed = performance.now() - (btnFlash[b.id] || -1e9) < 150;
    ctx.fillStyle = pressed ? 'rgba(47,129,247,.7)' : 'rgba(22,27,34,.7)';
    ctx.strokeStyle = b.id === 'pick' ? '#58a6ff' : 'rgba(255,255,255,.4)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x, b.y + 4);
  }
}

$('rotate').textContent = '가로 화면으로 돌려주세요';
setTouchMode(matchMedia('(pointer: coarse)').matches);
resize();
requestAnimationFrame(draw);

$('logout').onclick = async () => { await fetch('/auth/logout', { method: 'POST' }); location.reload(); };
boot();

// Binario XVI in the browser: the screens (title, characters, loyalty card, the journey, its end),
// the input (keys, mouse, touch), the HUD and the departures board, the announcer, saving. The
// rules are the game folder (game/) on the OpenRogue engine (vendor/openrogue); this file only
// shows a run and sends it the player's commands.
import { engineFromUrl } from '../vendor/openrogue/src/browser.js';
import { createRenderer } from '../vendor/openrogue/src/render.js';
import { drawBoard, dots, glyphWidth } from './board.js';
import * as snd from './sound.js';
import { gameHooks, paintTrain } from './art.js';
import { trackAchievements } from './achievements.js';
import { decode as decodeCode, newRunWith, saveWith, loadWith } from './dirigente.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
const KEYS = { settings: 'binario-xvi:settings', run: 'binario-xvi:run' };
const phone = () => matchMedia('(max-width: 760px)').matches;
const params = new URLSearchParams(location.search);

let engine; let G; let t; let atlas; let atlasImg; let renderer;
let st = null; let cam = null; let card; let settings; let ach;
let chosenClass = null; let hoverCell = null; let busy = null; let subtitleTimer = 0; let toastTimer = 0;
let lastBoardChange = 0; let lastBoardKey = '';

// ---------------------------------------------------------------------------------------------
// Boot

async function boot() {
  window.WavedashHook?.progress(0.1);
  // Italian by default; English when chosen (and remembered), or with ?lang=en.
  settings = { lang: 'it', voice: true, sound: true, ...store.get(KEYS.settings, {}) };
  if (params.get('lang')) settings.lang = params.get('lang');
  if (params.get('voice') === 'off') settings.voice = false;
  const [eng, aj, img] = await Promise.all([
    // ?set=name=value,name=value overrides the game's parameters (for tests: ?set=strike_chance=1).
    engineFromUrl(new URL('game/', location.href), { params: Object.fromEntries((params.get('set') || '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, Number.isFinite(Number(v)) ? Number(v) : v]; })) }),
    fetch('art/atlas.json').then((r) => r.json()),
    new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'art/atlas.png'; }),
  ]);
  window.WavedashHook?.progress(0.8);
  engine = eng; G = engine.game; atlas = aj; atlasImg = img;
  card = engine.card.from(store.get(G.meta.key, null));
  ach = trackAchievements(() => window.openachievements);
  renderer = createRenderer($('#map'), atlasImg, atlas, { hooks: gameHooks(() => st) });
  snd.setVoice(settings.voice); snd.setSound(settings.sound);
  applyLang();
  bindUi();
  const saved = store.get(KEYS.run, null);
  $('#btn-continue').hidden = !saved;
  show('title');
  window.WavedashHook?.ready();
  requestAnimationFrame(frame);
  exposeHook();
  if (params.get('seed') && params.get('play') !== null) startRun({ seed: params.get('seed'), cls: params.get('class') || 'pendolare' });
}

function applyLang() {
  t = engine.texts(settings.lang);
  document.documentElement.lang = settings.lang;
  // The achievements in the player's language: the library's toasts and list ask for them.
  window.achText = (v) => {
    const k = `ach.${v.id}`;
    const title = t(`${k}.title`); const description = t(`${k}.desc`);
    return title === `${k}.title` ? null : { title, description };
  };
  const oa = window.openachievements;
  if (oa && oa.opts) { oa.opts.unlockedText = t('ui.ach_unlocked'); oa.opts.listTitle = t('ui.achievements'); }
  for (const el of $$('[data-t]')) el.textContent = t(el.dataset.t);
  $('#btn-lang').textContent = settings.lang === 'it' ? 'English' : 'Italiano';
  $('#btn-voice').textContent = t(settings.voice ? 'ui.voice_on' : 'ui.voice_off');
  $('#btn-sound').textContent = t(settings.sound ? 'ui.sound_on' : 'ui.sound_off');
  const slot = $('.install-slot');
  if (slot) slot.dataset.note = '';
  buildActions();
  if (st) updateHud();
}

function saveSettings() { store.set(KEYS.settings, settings); }

function show(id) {
  for (const s of $$('.screen')) s.hidden = s.id !== id;
  if (id === 'classes') buildClasses();
  if (id === 'card') buildCard();
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------------------------
// The title, characters and the loyalty card

function bindUi() {
  $('#btn-play').onclick = () => show('classes');
  $('#btn-continue').onclick = () => continueRun();
  $('#btn-card').onclick = () => show('card');
  $('#btn-code').onclick = () => openCode();
  $('#btn-end-card').onclick = () => show('card');
  $('#btn-ach').onclick = () => window.openachievements?.showList?.() ?? window.openachievements?.toggleList?.();
  $('#btn-how').onclick = () => dialog(`<h3>${esc(t('ui.how'))}</h3>${t('how.text').trim().split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join('')}<p class="r-common"><small>${esc(t('ui.keys_hint'))}</small></p>`);
  $('#btn-lang').onclick = () => { settings.lang = settings.lang === 'it' ? 'en' : 'it'; saveSettings(); applyLang(); };
  $('#btn-voice').onclick = () => { settings.voice = !settings.voice; snd.setVoice(settings.voice); saveSettings(); applyLang(); };
  $('#btn-sound').onclick = () => { settings.sound = !settings.sound; snd.setSound(settings.sound); saveSettings(); applyLang(); };
  for (const b of $$('[data-go]')) b.onclick = () => show(b.dataset.go);
  $('#btn-start').onclick = () => startRun({ seed: $('#seed').value.trim() || randomSeed(), cls: chosenClass || 'pendolare' });
  $('#btn-again').onclick = () => show('classes');
  $('#btn-end-title').onclick = () => { $('#btn-continue').hidden = true; show('title'); };
  $('#btn-save').onclick = () => downloadSave();
  $('#btn-menu').onclick = () => openMenu();
  $('#board').onclick = () => openBoard();
  const map = $('#map');
  map.addEventListener('pointerdown', onPointer);
  map.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && cam) { hoverCell = renderer.cellAt(cam, e.offsetX, e.offsetY); describeHover(); } });
  map.addEventListener('pointerleave', () => { hoverCell = null; describeHover(); });
  addEventListener('keydown', onKey);
  addEventListener('resize', () => st && updateHud());
}

const randomSeed = () => `${['binario', 'ritardo', 'saetta', 'tortellino', 'piccione', 'sciopero', 'carrozza'][Math.floor(Math.random() * 7)]}-${Math.floor(Math.random() * 100000)}`;

function spriteCanvas(name, frame = [1, 0], scale = 4) {
  const sp = atlas.sprites[name];
  const c = document.createElement('canvas');
  if (!sp) return c;
  const [fc, fr] = sp.frames || [1, 1];
  const fw = sp.w / fc; const fh = sp.h / fr;
  c.width = fw * scale; c.height = fh * scale;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(atlasImg, sp.x + frame[0] * fw, sp.y + frame[1] * fh, fw, fh, 0, 0, fw * scale, fh * scale);
  return c;
}

function buildClasses() {
  const list = $('#class-list');
  list.replaceChildren();
  chosenClass = chosenClass && card.classes.includes(chosenClass) ? chosenClass : card.classes[0];
  for (const c of G.classes) {
    const locked = !card.classes.includes(c.id);
    const b = document.createElement('button');
    b.className = `class-card${locked ? ' locked' : ''}`;
    b.setAttribute('aria-pressed', String(c.id === chosenClass));
    b.disabled = locked;
    const pat = c.stats.patience ?? 70;
    b.append(spriteCanvas(c.sprite));
    const h = document.createElement('h3'); h.textContent = t(`class.${c.id}.name`);
    const p = document.createElement('p'); p.textContent = locked ? t('ui.locked', { points: c.unlock }) : t(`class.${c.id}.desc`);
    const m = document.createElement('div'); m.className = 'stats-mini';
    m.textContent = `${t('stat.patience.name')} ${pat} · ${engine.euros(c.money, settings.lang)} · ${c.luggage} kg`;
    b.append(h, p, m);
    b.onclick = () => { chosenClass = c.id; buildClasses(); };
    list.append(b);
  }
  const pk = $('#perk-pick');
  pk.replaceChildren();
  for (const id of card.perks) {
    const b = document.createElement('button');
    b.className = 'chip small';
    b.textContent = t(`perk.${id}.name`);
    b.setAttribute('aria-pressed', String(card.active.includes(id)));
    b.onclick = () => { engine.card.toggle(card, id); saveCard(); buildClasses(); };
    pk.append(b);
  }
  if (card.perks.length) { const n = document.createElement('small'); n.className = 'parody'; n.textContent = t('ui.perk_slots', { slots: G.meta.slots }); pk.append(n); }
}

// ---------------------------------------------------------------------------------------------
// The code from Dirigente Movimento

let pendingCode = null;

function openCode() {
  dialog(`<h3>${esc(t('ui.dirigente_code'))}</h3><p>${esc(t('ui.dirigente_text'))}</p>
    <p><input id="code-in" type="text" autocomplete="off" spellcheck="false" placeholder="XVI-XXXXX-XXXXX" value="${esc(pendingCode || '')}" class="code-in"></p>
    <p id="code-msg" class="r-common"></p>
    <div class="row"><button id="code-ok" class="primary">${esc(t('ui.dirigente_use'))}</button>${pendingCode ? `<button id="code-clear" class="small">${esc(t('ui.dirigente_clear'))}</button>` : ''}</div>`);
  const input = $('#code-in');
  const msg = $('#code-msg');
  const check = () => {
    const d = decodeCode(input.value);
    msg.textContent = !input.value.trim() ? '' : d ? t('ui.dirigente_preview', { list: Object.entries(d).map(([k, v]) => `${engine.game.destinations.find((x) => x.id === k)?.name || k} +${v}′`).join(', ') }) : t('ui.dirigente_bad');
    return d;
  };
  input.oninput = check;
  check();
  $('#code-ok').onclick = () => {
    if (!check()) return;
    pendingCode = input.value.trim().toUpperCase();
    $('#dlg').close();
    showCode();
    show('classes');
  };
  const clr = $('#code-clear');
  if (clr) clr.onclick = () => { pendingCode = null; $('#dlg').close(); showCode(); };
}

function showCode() {
  for (const el of document.querySelectorAll('.code-chip')) {
    el.hidden = !pendingCode;
    el.textContent = pendingCode ? t('ui.dirigente_active', { code: pendingCode }) : '';
  }
}

function saveCard() { store.set(G.meta.key, card); }

function buildCard() {
  const body = $('#card-body');
  const stamps = Array.from({ length: 10 }, (_, i) => `<span class="stamp${i < (card.wins % 10 || (card.wins && card.wins % 10 === 0 ? 10 : 0)) ? ' on' : ''}">${i < card.wins % 10 || (card.wins && card.wins % 10 === 0) ? 'XVI' : ''}</span>`).join('');
  const perks = G.perks.filter((p) => p.card).map((p) => {
    const owned = card.perks.includes(p.id); const on = card.active.includes(p.id);
    const btn = owned ? `<button class="small" data-toggle="${p.id}">${esc(t(on ? 'ui.perk_on' : 'ui.perk_off'))}</button>`
      : `<button class="small primary" data-buy="${p.id}" ${card.points < p.cost ? 'disabled' : ''}>${esc(t('ui.perk_buy', { cost: p.cost }))}</button>`;
    return `<div class="perk-row"><div><b>${esc(t(`perk.${p.id}.name`))}</b><p>${esc(t(`perk.${p.id}.desc`))}</p></div>${btn}</div>`;
  }).join('');
  const unlocks = G.classes.filter((c) => c.unlock > 0).map((c) => {
    const pct = Math.min(100, Math.round((card.total / c.unlock) * 100));
    return `<div class="unlock-row"><span style="min-width:170px">${esc(t(`class.${c.id}.name`))}</span><span class="meter"><i style="width:${pct}%"></i></span><span>${card.classes.includes(c.id) ? '✓' : `${card.total}/${c.unlock}`}</span></div>`;
  }).join('');
  body.innerHTML = `
    <div class="loyalty"><h3>CARTA FEDELTÀ</h3><span class="chip"></span><span class="name">Binario XVI</span>
      <div class="pts">${card.points}<small>${esc(t('ui.points', { points: '' }).trim())}</small></div>
      <div class="stamps">${stamps}</div></div>
    <div class="card-sec"><p>${esc(t('ui.total_points', { points: card.points, total: card.total }))}<br>${esc(t('ui.runs', { runs: card.runs, wins: card.wins }))}</p></div>
    <div class="card-sec"><h3>${esc(t('ui.perks'))}</h3><p class="parody">${esc(t('ui.perk_slots', { slots: G.meta.slots }))}</p>${perks}</div>
    <div class="card-sec">${unlocks}</div>`;
  for (const b of body.querySelectorAll('[data-buy]')) b.onclick = () => { engine.card.buy(card, b.dataset.buy); saveCard(); buildCard(); };
  for (const b of body.querySelectorAll('[data-toggle]')) b.onclick = () => { engine.card.toggle(card, b.dataset.toggle); saveCard(); buildCard(); };
}

// ---------------------------------------------------------------------------------------------
// A run

function startRun({ seed, cls }) {
  // A code from Dirigente Movimento, if one was entered: this run's board starts from its delays.
  st = newRunWith(engine, { seed, cls, perks: card.active }, pendingCode);
  if (pendingCode) { pendingCode = null; showCode(); }
  ach.reset();
  renderer.invalidate();
  store.set(KEYS.run, saveWith(engine, st));
  show('game');
  $('#log').replaceChildren();
  toast(t(`log.level.${st.levels[st.p.lvl].id}`));
  updateHud();
}

function continueRun() {
  const saved = store.get(KEYS.run, null);
  if (!saved) return;
  try {
    st = loadWith(engine, saved);
    ach.reset();
    renderer.invalidate();
    show('game');
    updateHud();
  } catch (e) {
    console.warn(e);
    store.del(KEYS.run);
    $('#btn-continue').hidden = true;
  }
}

/** Plays one command. Returns whether it was played. */
function play(cmd) {
  if (!st || st.end) return false;
  const lvl = st.p.lvl;
  const r = engine.act(st, cmd);
  if (!r.ok) {
    if (r.why !== 'over') toast(t(`why.${r.why}`));
    if (settings.sound) snd.bump();
    return false;
  }
  ach.after(st);
  handleOut(st.out);
  if (st.p.lvl !== lvl) renderer.invalidate();
  if (st.end) finishRun();
  else store.set(KEYS.run, saveWith(engine, st));
  updateHud();
  return true;
}

function handleOut(out) {
  for (const o of out) {
    if (o.t === 'announce') announce(o.k, o.a);
    else if (o.t === 'sound') {
      if (o.k === 'chime') snd.chime();
      else if (o.k === 'beep') snd.beeps(5);
      else if (o.k === 'doors') snd.hiss();
    } else if (o.t === 'loot') snd.ding(G.index.items.get(o.item)?.rarity);
    else if (o.t === 'level') toast(t(`log.level.${o.id}`));
  }
}

function headphones() { return st && (st.p.status.cuffie !== undefined || st.p.status.cuffie_nc !== undefined); }

function announce(key, args) {
  const it = engine.texts('it')(`announce.${key}`, args);
  const sub = $('#subtitle');
  clearTimeout(subtitleTimer);
  if (headphones()) {
    sub.innerHTML = esc(t('ui.announce_missed'));
  } else if (settings.lang === 'it') {
    sub.innerHTML = esc(it);
    const wait = snd.chime();
    snd.announce(it, wait);
  } else {
    sub.innerHTML = `<span class="it">${esc(it)}</span>${esc(t(`announce.${key}`, args))}`;
    const wait = snd.chime();
    snd.announce(it, wait);
  }
  sub.hidden = false;
  subtitleTimer = setTimeout(() => { sub.hidden = true; }, Math.max(6000, it.length * 75));
  lastBoardChange = performance.now();
}

function finishRun() {
  stopBusy();
  const s = st.board.services[st.board.mine];
  const res = engine.card.record(card, st);
  saveCard();
  const unlocked = ach.ended(st);
  store.del(KEYS.run);
  $('#btn-continue').hidden = true;
  const endEl = $('#end');
  endEl.classList.toggle('lose', !st.end.win);
  $('#end-title').textContent = t(`ending.${st.end.id}.title`);
  $('#end-text').textContent = t(`ending.${st.end.id}.text`);
  const v = engine.view(st);
  const line = t('ui.journey', { train: s.train, number: s.number, time: v.service.time, dest: v.service.dest });
  const items = [
    [line, ''],
    [t('ui.waited', { m: Math.round(st.time / 60), delay: s.delay }), ''],
    [`${t('ui.coach', { coach: s.coach })} · ${t('ui.sector')} ${'ABCDEFGHIJKL'[(s.reversed ? s.coaches + 1 - s.coach : s.coach) - 1]}`, ''],
    [`${t('stat.patience.name')}: ${Math.round(st.p.stats.patience)}`, ''],
  ];
  $('#end-stats').innerHTML = items.map(([a]) => `<li><b>${esc(a)}</b></li>`).join('');
  $('#end-points').innerHTML = `${esc(t('ui.points', { points: res.points }))}${res.classes.map((c) => `<span class="unlock">${esc(t('ui.unlocked', { name: t(`class.${c}.name`) }))}</span>`).join('')}`;
  setTimeout(() => {
    show('end');
    drawEndBoard();
  }, st.end.win ? 900 : 600);
  window.__binarioLastUnlocked = unlocked;
}

function downloadSave() {
  if (!st) return;
  const blob = new Blob([JSON.stringify(saveWith(engine, st))], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `binario-xvi-${st.seed}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------------------------------------
// Input

const DIRS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: null, a: [-1, 0], d: null, k: [0, -1], j: [0, 1], h: null, l: [1, 0], y: [-1, -1], u: [1, -1], b: null, n: [1, 1],
};
const MOVE_KEYS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], W: [0, -1], A: [-1, 0], S: [0, 1], D: [1, 0],
  k: [0, -1], j: [0, 1], l: [1, 0], y: [-1, -1], u: [1, -1], n: [1, 1], Home: [-1, -1], PageUp: [1, -1], End: [-1, 1], PageDown: [1, 1] };
// Letters double as moves (WASD) and actions; WASD move, the actions have their own letters.
const ACTION_KEYS = { p: 'permesso', x: 'schiva', s: 'sospiro', o: 'occhiataccia', i: 'chiedi' };

function onKey(e) {
  if ($('#game').hidden || !st) return;
  if ($('#dlg').open || window.openachievements?.isListOpen?.()) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  let d = MOVE_KEYS[k] || (k === 'w' ? [0, -1] : k === 'a' ? [-1, 0] : k === 'd' && !e.shiftKey ? [1, 0] : null);
  if (k === 'S' || (k === 's' && e.shiftKey)) d = [0, 1];
  if (k === 'b' && e.shiftKey) d = [-1, 1];
  if (d) { e.preventDefault(); stopBusy(); closePop(); move(d); return; }
  if (k === 'ArrowDown') return;
  const a = ACTION_KEYS[k] || (k === 'g' ? null : null);
  if (a) { e.preventDefault(); social(a); return; }
  switch (k) {
    case ' ': case '.': e.preventDefault(); stopBusy(); play({ t: 'wait' }); break;
    case 'z': case 'Z': e.preventDefault(); rest(); break;
    case 'e': case 'E': case 'Enter': e.preventDefault(); useHere(); break;
    case 'g': case ',': e.preventDefault(); play({ t: 'pick' }); break;
    case 'h': case 'H': e.preventDefault(); toggleHeadphones(); break;
    case 'b': case 'B': e.preventDefault(); openBoard(); break;
    case 'Tab': case 'I': e.preventDefault(); openBag(); break;
    case 'Escape': e.preventDefault(); stopBusy(); closePop(); break;
    case 'm': case 'M': openMenu(); break;
    default: break;
  }
}

function move(d) {
  play({ t: 'move', d });
}

/** The adjacent actor a social move aims at: the one the player faces, else the nearest. */
function targetActor() {
  const p = st.p;
  const adj = st.actors.filter((a) => a.lvl === p.lvl && a.mode !== 'gone' && Math.max(Math.abs(a.x - p.x), Math.abs(a.y - p.y)) === 1);
  if (!adj.length) return null;
  const f = [[0, -1], [1, 0], [0, 1], [-1, 0]][p.dir];
  return adj.find((a) => a.x === p.x + f[0] && a.y === p.y + f[1]) || adj.find((a) => a.uid === p.held) || adj[0];
}

function social(id, target = null) {
  stopBusy();
  const a = target || targetActor();
  if (!a) { toast(t('why.no-target')); return; }
  play({ t: 'act', a: id, at: [a.x, a.y] });
  closePop();
}

function useHere(at = null) {
  stopBusy();
  const L = st.levels[st.p.lvl];
  const here = st.p.y * L.w + st.p.x;
  const cells = at ? [at[1] * L.w + at[0]] : [here, ...engine.STEPS.map(([dx, dy]) => (st.p.y + dy) * L.w + st.p.x + dx)];
  for (const k of cells) {
    const f = L.fix[k];
    if (!f) continue;
    const def = G.index.fixtures.get(f.id);
    const xy = [k % L.w, Math.floor(k / L.w)];
    if (def.shop.length) { openShop(def, xy); return; }
    if (f.id === 'tabellone') { play({ t: 'interact', at: k === here ? undefined : xy }); openBoard(); return; }
    play({ t: 'interact', at: k === here ? undefined : xy });
    return;
  }
  if ((L.items[here] || []).length) { play({ t: 'pick' }); return; }
  toast(t('why.no-fixture'));
}

function toggleHeadphones() {
  const id = st.p.items.cuffie_nc ? 'cuffie_nc' : 'cuffie';
  if (!engine.check(st, { t: 'toggle', status: id })) play({ t: 'toggle', status: id });
  else toast(t('why.cannot'));
}

function onPointer(e) {
  if (!st || st.end || !cam) return;
  e.preventDefault();
  const [x, y] = renderer.cellAt(cam, e.offsetX, e.offsetY);
  const p = st.p; const L = st.levels[p.lvl];
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return;
  closePop();
  const dx = x - p.x; const dy = y - p.y;
  const near = Math.max(Math.abs(dx), Math.abs(dy));
  const actor = st.actors.find((a) => a.lvl === p.lvl && a.x === x && a.y === y && a.mode !== 'gone');
  if (near === 0) { openHere(e); return; }
  if (near === 1) {
    if (actor && actor.mode !== 'calm') { openActorPop(actor, e); return; }
    const f = L.fix[y * L.w + x];
    if (f && !G.index.fixtures.get(f.id).walk) { useHere([x, y]); return; }
    stopBusy();
    move([dx, dy]);
    return;
  }
  travel(x, y);
}

function travel(x, y) {
  stopBusy();
  const path = engine.pathTo(st, x, y);
  if (!path.length) { toast(t('why.no-path')); return; }
  const token = {};
  busy = token;
  const startPatience = st.p.stats.patience;
  const seen = new Set(visibleActors());
  const step = () => {
    if (busy !== token || !st || st.end) return;
    const next = path.shift();
    if (!next) { busy = null; return; }
    const d = [next[0] - st.p.x, next[1] - st.p.y];
    if (Math.abs(d[0]) > 1 || Math.abs(d[1]) > 1) { busy = null; return; }   // carried off the path
    const lvl = st.p.lvl;
    if (!play({ t: 'move', d })) { busy = null; return; }
    const stop = st.out.some((o) => o.t === 'announce' || o.t === 'end' || o.t === 'level') || st.p.held || st.p.lvl !== lvl
      || st.p.stats.patience < startPatience - 4 || visibleActors().some((u) => !seen.has(u) && near(u) <= 4);
    if (stop) { busy = null; return; }
    if (st.p.x !== next[0] || st.p.y !== next[1]) {
      // A walkway or an escalator moved us: walk on from where we are.
      const rest = engine.pathTo(st, x, y);
      path.length = 0; path.push(...rest);
    }
    setTimeout(step, 70);
  };
  step();
}

function visibleActors() {
  const v = engine.view(st);
  return v.actors.filter((a) => v.visible.has(a.y * v.level.w + a.x)).map((a) => a.uid);
}
function near(uid) { const a = st.actors.find((x) => x.uid === uid); return a ? Math.max(Math.abs(a.x - st.p.x), Math.abs(a.y - st.p.y)) : 99; }

/** Waits until something happens (at most six minutes). */
function rest() {
  stopBusy();
  const token = {};
  busy = token;
  let n = 0;
  const start = st.p.stats.patience;
  const step = () => {
    if (busy !== token || !st || st.end) return;
    if (!play({ t: 'wait' })) { busy = null; return; }
    n++;
    const stop = n >= 36 || st.out.some((o) => o.t === 'announce' || o.t === 'end' || (o.t === 'message' && /^(engage|doors|steal|school)/.test(o.k)))
      || st.p.held || st.actors.some((a) => a.lvl === st.p.lvl && a.mode !== 'gone' && a.mode !== 'calm' && Math.max(Math.abs(a.x - st.p.x), Math.abs(a.y - st.p.y)) === 1)
      || st.p.stats.patience < start - 6;
    if (stop) { busy = null; return; }
    setTimeout(step, 45);
  };
  step();
}

function stopBusy() { busy = null; }

// ---------------------------------------------------------------------------------------------
// Pop-ups and dialogs

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function placePop(pop, e) {
  const view = $('#view').getBoundingClientRect();
  pop.hidden = false;
  const w = pop.offsetWidth; const h = pop.offsetHeight;
  let x = e.clientX - view.left + 12; let y = e.clientY - view.top + 12;
  if (x + w > view.width - 8) x = Math.max(8, e.clientX - view.left - w - 12);
  if (y + h > view.height - 8) y = Math.max(8, view.height - h - 8);
  pop.style.left = `${x}px`; pop.style.top = `${y}px`;
}

function closePop() { $('#pop').hidden = true; }

function openActorPop(actor, e) {
  const d = G.index.actors.get(actor.def);
  const pop = $('#pop');
  const pct = Math.max(0, Math.round((actor.resolve / d.resolve) * 100));
  pop.innerHTML = `<h4>${esc(t(`actor.${d.id}.name`))}</h4><p>${esc(t(`actor.${d.id}.desc`))}</p><div class="bar-mini"><i style="width:${pct}%"></i></div>`;
  for (const a of G.actions.filter((x) => x.target === 'actor')) {
    const b = document.createElement('button');
    const immune = d.immune.includes(a.id) || a.tags.some((tg) => d.immune.includes(tg));
    b.textContent = `${t(`action.${a.id}.name`)}${immune ? ' ✗' : (d.weak[a.id] ?? 1) > 1 ? ' ★' : ''}`;
    b.onclick = (ev) => { ev.stopPropagation(); social(a.id, actor); };
    pop.append(b);
  }
  placePop(pop, e);
}

function openHere(e) {
  const pop = $('#pop');
  const L = st.levels[st.p.lvl]; const k = st.p.y * L.w + st.p.x;
  pop.innerHTML = `<h4>${esc(t('ui.here'))}</h4>`;
  const add = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = (ev) => { ev.stopPropagation(); closePop(); fn(); }; pop.append(b); };
  if ((L.items[k] || []).length) add(`${t('ui.pick')}: ${t(`item.${L.items[k][0]}.name`)}`, () => play({ t: 'pick' }));
  if (L.fix[k]) add(`${t('ui.interact')}: ${t(`fixture.${L.fix[k].id}.name`)}`, () => useHere());
  add(t('ui.wait'), () => play({ t: 'wait' }));
  add(`${t('ui.wait')} ×36`, () => rest());
  add(t('ui.inventory'), () => openBag());
  placePop(pop, e);
}

function dialog(html, onOpen) {
  const dlg = $('#dlg');
  $('#dlg-body').innerHTML = html;
  if (onOpen) onOpen($('#dlg-body'));
  if (!dlg.open) dlg.showModal();
}
function closeDialog() { const d = $('#dlg'); if (d.open) d.close(); }

function itemRow(id, n, btnLabel, enabled = true, price = null) {
  const it = G.index.items.get(id);
  return `<div class="${price === null ? 'inv-row' : 'shop-row'}"><span data-icon="${it.sprite}"></span><div><b class="r-${it.rarity}">${esc(t(`item.${id}.name`))}${n > 1 ? ` ×${n}` : ''}</b>${price !== null ? ` · ${esc(engine.euros(price, settings.lang))}` : ''}<p>${esc(t(`item.${id}.desc`))}</p></div>${btnLabel ? `<button class="small" data-item="${id}" ${enabled ? '' : 'disabled'}>${esc(btnLabel)}</button>` : '<span></span>'}</div>`;
}
function fillIcons(root) { for (const s of root.querySelectorAll('[data-icon]')) s.replaceWith(spriteCanvas(s.dataset.icon, [0, 0], 2)); }

function openBag() {
  const ids = Object.keys(st.p.items).filter((id) => st.p.items[id] > 0);
  const rows = ids.map((id) => {
    const it = G.index.items.get(id);
    const usable = it.use.length && !engine.check(st, { t: 'use', item: id });
    return itemRow(id, st.p.items[id], it.use.length ? t('ui.use') : null, usable);
  }).join('');
  dialog(`<h3>${esc(t('ui.inventory'))}</h3>${rows || `<p>${esc(t('ui.empty_bag'))}</p>`}<p class="money">${esc(t('ui.money'))}: ${esc(engine.euros(st.p.money, settings.lang))} · ${esc(t('ui.luggage', { kg: engine.view(st).luggage.toFixed(1) }))}</p>`, (root) => {
    fillIcons(root);
    for (const b of root.querySelectorAll('[data-item]')) b.onclick = () => { play({ t: 'use', item: b.dataset.item }); closeDialog(); };
  });
}

function openShop(def, at) {
  const rows = def.shop.map((id) => itemRow(id, 1, t('ui.buy'), !engine.check(st, { t: 'buy', item: id, at }), G.index.items.get(id).price)).join('');
  dialog(`<h3>${esc(t(`fixture.${def.id}.name`))}</h3>${rows}<p class="money">${esc(t('ui.money'))}: ${esc(engine.euros(st.p.money, settings.lang))}</p>`, (root) => {
    fillIcons(root);
    for (const b of root.querySelectorAll('[data-item]')) b.onclick = () => { play({ t: 'buy', item: b.dataset.item, at }); openShop(def, at); };
  });
}

function openBoard() {
  dialog(`<h3>${esc(t('ui.board_title'))}</h3><canvas id="big-board" class="dotboard" style="height:${phone() ? 200 : 260}px"></canvas>`, () => {
    requestAnimationFrame(() => { const c = $('#big-board'); if (c) drawBoard(c, engine.view(st).board, t, { compact: phone(), rising: st.vars.rising === 1, rows: 8 }); });
  });
}

function openMenu() {
  dialog(`<h3>Binario XVI</h3><div class="menu" style="width:100%">
    <button data-m="board">${esc(t('ui.board_title'))}</button>
    <button data-m="bag">${esc(t('ui.inventory'))}</button>
    <button data-m="how">${esc(t('ui.how'))}</button>
    <button data-m="ach">${esc(t('ui.achievements'))}</button>
    <button data-m="voice">${esc(t(settings.voice ? 'ui.voice_on' : 'ui.voice_off'))}</button>
    <button data-m="sound">${esc(t(settings.sound ? 'ui.sound_on' : 'ui.sound_off'))}</button>
    <button data-m="lang">${settings.lang === 'it' ? 'English' : 'Italiano'}</button>
    <button data-m="save">${esc(t('ui.download_save'))}</button>
    <button data-m="quit">${esc(t('ui.quit'))}</button>
    <button data-m="title">${esc(t('ui.title_screen'))}</button></div>
    <p class="parody">${esc(t('ui.seed'))}: ${esc(st.seed)} · ${esc(t('ui.fingerprint'))}: ${engine.fingerprint(st)}</p>`, (root) => {
    for (const b of root.querySelectorAll('[data-m]')) {
      b.onclick = () => {
        const m = b.dataset.m;
        closeDialog();
        if (m === 'board') openBoard();
        else if (m === 'bag') openBag();
        else if (m === 'how') $('#btn-how').click();
        else if (m === 'ach') $('#btn-ach').click();
        else if (m === 'voice') $('#btn-voice').click();
        else if (m === 'sound') $('#btn-sound').click();
        else if (m === 'lang') $('#btn-lang').click();
        else if (m === 'save') downloadSave();
        else if (m === 'quit') confirmQuit();
        else if (m === 'title') { stopBusy(); $('#btn-continue').hidden = !st || !!st.end; show('title'); }
      };
    }
  });
}

function confirmQuit() {
  dialog(`<h3>${esc(t('ui.quit'))}</h3><p>${esc(t('ui.quit_confirm'))}</p><div class="row"><button class="primary" data-q="yes">${esc(t('ui.yes'))}</button><button data-q="no">${esc(t('ui.no'))}</button></div>`, (root) => {
    root.querySelector('[data-q="yes"]').onclick = () => { closeDialog(); play({ t: 'quit' }); };
    root.querySelector('[data-q="no"]').onclick = () => closeDialog();
  });
}

let toastText = '';
function toast(text) {
  if (!text) return;
  const el = $('#toast');
  toastText = text;
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

// ---------------------------------------------------------------------------------------------
// The HUD

function buildActions() {
  const nav = $('#actions');
  if (!nav) return;
  nav.replaceChildren();
  const add = (label, key, fn, cls = '') => {
    const b = document.createElement('button');
    b.innerHTML = `<span>${esc(label)}</span><kbd>${esc(key)}</kbd>`;
    if (cls) b.className = cls;
    b.onclick = fn;
    nav.append(b);
    return b;
  };
  const keyOf = { permesso: 'P', schiva: 'X', sospiro: 'S', occhiataccia: 'O', chiedi: 'I' };
  for (const a of G.actions) add(t(`action.${a.id}.name`), keyOf[a.id] || '', () => social(a.id));
  const sep = document.createElement('span'); sep.className = 'sep'; nav.append(sep);
  add(t('ui.headphones'), 'H', () => toggleHeadphones(), 'hp');
  add(t('ui.interact'), 'E', () => useHere());
  add(t('ui.wait'), '␣', () => { stopBusy(); play({ t: 'wait' }); });
  add(`${t('ui.wait')} ⏩`, 'Z', () => rest());
  add(t('ui.inventory'), 'Tab', () => openBag());
  add('≡', 'M', () => openMenu());
}

function clockText(sec) {
  const m = Math.floor(sec / 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function updateHud() {
  if (!st) return;
  const v = engine.view(st);
  const p = st.p;
  $('#clock').textContent = clockText(v.clock);
  const L = st.levels[p.lvl];
  $('#where').textContent = `${t(`level.${L.id}.name`)} · ${L.depth} m`;
  // Your train, as you know it.
  const s = v.service;
  const mine = v.board.find((r) => r.mine);
  const known = s.trueDelay !== null ? s.trueDelay : s.delay;
  const left = Math.round((st.board.services[st.board.mine].sched + known * 60 - st.time) / 60);
  const captive = p.status.captive !== undefined;
  const sector = s.stop > 0 ? `${t('ui.sector')} <b>${'ABCDEFGHIJKL'[s.stop - 1]}</b>` : `${t('ui.sector')} <b>?</b>`;
  $('#service').innerHTML = `
    <span class="train">${esc(`${s.train} ${s.number} · ${s.time} → ${s.dest}`)}</span>
    <span class="left">${s.cancelled ? esc(t('ui.cancelled')) : esc(t('ui.minutes_left', { m: Math.max(0, left) }))} · ${esc(t('ui.board_platform'))} ${mine ? mine.platform : '?'}</span>
    <span class="coach">${esc(t('ui.coach', { coach: s.coach }))} · ${sector}</span>
    <span class="app ${s.trueDelay === null ? 'dead' : ''}">📱 ${esc(s.trueDelay !== null ? (s.trueDelay > 0 ? t('ui.app_delay', { delay: s.trueDelay }) : t('ui.app_on_time')) : captive ? t('ui.app_captive') : t('ui.app_dead'))}</span>`;
  // Stats.
  const bars = [];
  for (const sd of G.stats) {
    const max = p.max[sd.id];
    if (!max) continue;
    const val = p.stats[sd.id];
    const pct = Math.round((val / max) * 100);
    const warn = sd.bad ? val >= 70 : val <= max * 0.25;
    bars.push(`<div class="stat ${sd.id === 'patience' ? 'pat' : ''} ${warn ? 'warn' : ''}"><span>${esc(t(`stat.${sd.id}.name`))}</span><span class="meter"><i style="width:${pct}%;background:${sd.color}"></i></span><span class="v">${Math.round(val)}</span></div>`);
  }
  const statuses = Object.keys(p.status).filter((id) => G.index.statuses.get(id).hud).map((id) => {
    const bad = ['crash', 'hungry', 'bursting', 'emergency', 'offline', 'rain', 'captive', 'sciopero'].includes(id);
    return `<span class="${bad ? 'bad' : 'good'}">${esc(t(`status.${id}.name`))}</span>`;
  }).join('');
  $('#stats').innerHTML = `${bars.join('')}<div class="money"><span>${esc(t('ui.money'))} ${esc(engine.euros(p.money, settings.lang))}</span><span>${esc(t('ui.luggage', { kg: v.luggage.toFixed(1) }))}</span></div><div class="statuses">${statuses}</div>`;
  // The bag, at a glance.
  const bag = $('#bag');
  bag.replaceChildren();
  for (const id of Object.keys(p.items)) {
    const it = G.index.items.get(id);
    const b = document.createElement('button');
    b.className = it.rarity;
    b.title = t(`item.${id}.name`);
    b.append(spriteCanvas(it.sprite, [0, 0], 2));
    if (p.items[id] > 1) b.append(String(p.items[id]));
    b.onclick = () => (it.use.length && !engine.check(st, { t: 'use', item: id }) ? play({ t: 'use', item: id }) : dialog(itemRow(id, p.items[id], null), fillIcons));
    bag.append(b);
  }
  // The log.
  const log = $('#log');
  log.innerHTML = st.log.slice(-12).map((e) => `<li class="${e.announce ? 'ann' : ''}">${esc(logText(e))}</li>`).join('');
  // Headphones button state.
  const hp = $('.actions .hp');
  if (hp) hp.classList.toggle('on', headphones());
  const key = `${mine?.delay}|${mine?.platform}|${mine?.shownCancelled}|${st.vars.rising}`;
  if (key !== lastBoardKey) { lastBoardKey = key; lastBoardChange = performance.now(); }
}

function logText(e) {
  if (e.announce) return `♪ ${t(e.k, e.a)}`;
  const k = e.k;
  for (const key of [`log.${k}`, `log.${k.split('.')[0]}_any`]) if (t.has(key)) return t(key, e.a);
  return k;
}

function describeHover() {
  if (!st || !hoverCell) { return; }
  const [x, y] = hoverCell; const L = st.levels[st.p.lvl];
  if (x < 0 || y < 0 || x >= L.w || y >= L.h || !L.seen[y * L.w + x]) return;
  const k = y * L.w + x;
  const a = st.actors.find((u) => u.lvl === st.p.lvl && u.x === x && u.y === y && u.mode !== 'gone');
  let label = '';
  if (a && engine.view(st).visible.has(k)) label = t(`actor.${a.def}.name`);
  else if (L.fix[k]) label = t(`fixture.${L.fix[k].id}.name`);
  else if ((L.items[k] || []).length) label = t(`item.${L.items[k][0]}.name`);
  else { const tid = G.tiles[L.tiles[k]].id; if (t.has(`tile.${tid}.name`)) label = t(`tile.${tid}.name`); }
  $('#where').textContent = label ? `${t(`level.${L.id}.name`)} · ${label}` : `${t(`level.${L.id}.name`)} · ${L.depth} m`;
}

// ---------------------------------------------------------------------------------------------
// Drawing, every frame

let titleOffset = 0;
function frame(now) {
  if (!$('#game').hidden && st) {
    const v = engine.view(st);
    cam = renderer.draw(G, v, { playerSprite: G.index.classes.get(st.cls).sprite, time: now, minCols: phone() ? 11 : 17, minRows: phone() ? 9 : 11 });
    if (hoverCell && !phone()) {
      const ctx = $('#map').getContext('2d');
      ctx.strokeStyle = 'rgba(255,200,42,0.8)'; ctx.lineWidth = Math.max(1, cam.scale);
      ctx.strokeRect(hoverCell[0] * cam.span - cam.cx + 0.5, hoverCell[1] * cam.span - cam.cy + 0.5, cam.span - 1, cam.span - 1);
    }
    const blink = performance.now() - lastBoardChange < 6000 && Math.floor(now / 450) % 2 === 0;
    drawBoard($('#board'), v.board, t, { compact: true, rising: st.vars.rising === 1, blink, rows: phone() ? 2 : 7, destChars: phone() ? 9 : 12 });
  } else if (!$('#title').hidden) {
    drawTitle(now);
  }
  requestAnimationFrame(frame);
}

function drawTitle(now) {
  const c = $('#title-board');
  const ctx = c.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(c.clientWidth * dpr); const H = Math.round(c.clientHeight * dpr);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  ctx.fillStyle = '#07070a'; ctx.fillRect(0, 0, W, H);
  const d = Math.max(2, Math.floor(H / 12));
  const text = `   ${t('ui.subtitle')}   ·   BINARIO XVI   ·   `;
  const gw = glyphWidth(d);
  const total = text.length * gw;
  titleOffset = (now / 22) % total;
  const y = Math.round((H - 7 * (d + Math.max(1, Math.round(d / 3)))) / 2);
  dots(ctx, text + text, -Math.round(titleOffset), y, d, '#ffc82a', 'rgba(255,200,42,0.06)');
  drawTitleScene(now);
}

let sceneDrawn = 0;
function drawTitleScene(now) {
  const c = $('#title-scene');
  if (!c || now - sceneDrawn < 120) return;
  sceneDrawn = now;
  const ctx = c.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(c.clientWidth * dpr); const H = Math.round(c.clientHeight * dpr);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  ctx.imageSmoothingEnabled = false;
  const s = Math.max(1, Math.floor(H / (7 * 16)));
  const T = 16 * s;
  const cols = Math.ceil(W / T) + 1;
  const ox = Math.round((W - cols * T) / 2); const oy = Math.round((H - 7 * T) / 2);
  const tile = (name, x, y) => { const sp = atlas.sprites[name]; if (sp) ctx.drawImage(atlasImg, sp.x, sp.y, 16, 16, ox + x * T, oy + y * T, T, T); };
  const tall = (name, x, y, frame = null) => {
    const sp = atlas.sprites[name]; if (!sp) return;
    const [fc, fr] = sp.frames || [1, 1]; const fw = sp.w / fc; const fh = sp.h / fr;
    const [cx, cy] = frame || [0, 0];
    ctx.drawImage(atlasImg, sp.x + cx * fw, sp.y + cy * fh, fw, fh, ox + x * T + ((16 - fw) / 2) * s, oy + (y + 1) * T - fh * s - (fh > 16 ? 2 * s : 0), fw * s, fh * s);
  };
  ctx.fillStyle = '#050610'; ctx.fillRect(0, 0, W, H);
  for (let x = 0; x < cols; x++) {
    tile('wall@binari', x, 0);
    tile('track', x, 1); tile('track', x, 2);
    tile('platform_edge', x, 3);
    for (let y = 4; y < 7; y++) tile('floor_platform', x, y);
  }
  // The wall's face along the top.
  const wsp = atlas.sprites['wall@binari'];
  if (wsp) for (let x = 0; x < cols; x++) ctx.drawImage(atlasImg, wsp.face.x + 8, wsp.face.y + 8, 16, 16, ox + x * T, oy, T, T);
  paintTrain(ctx, ox + T * 1, oy + T, cols * 16 - 32, s, 'Saetta Rossa', Math.floor(now / 3000) % 2 === 0, 8, Math.floor(now / 1500) % 8 + 1);
  const walk = Math.floor(now / 300) % 4;
  tall('coach_board', 2, 4); tall('board', cols - 3, 4); tall('pillar', 6, 5); tall('bench', 9, 5);
  tall('pendolare', 4, 4, [[1, 0, 1, 2][walk], 2]);
  tall('turista_p', 8, 5, [1, 0]);
  tall('nonna', 11, 4, [[1, 0, 1, 2][(walk + 1) % 4], 1]);
  tall('piccione', 13, 5, [walk % 3, 0]);
  tall('sinistra', 15, 5, [1, 0]);
  tall('controllore', 17, 4, [1, 1]);
  tile('caffe', 10, 6);
  ctx.fillStyle = 'rgba(5,6,16,0.25)'; ctx.fillRect(0, 0, W, H);
}

function drawEndBoard() {
  const c = $('#end-board');
  if (!c || !st) return;
  drawBoard(c, engine.view(st).board.filter((r) => r.mine), t, { compact: true, rows: 1 });
}

// ---------------------------------------------------------------------------------------------
// For tests and the store's screenshots: window.__binario

function exposeHook() {
  window.__binario = {
    get engine() { return engine; },
    get state() { return st; },
    get card() { return card; },
    get settings() { return settings; },
    play,
    start: (seed, cls = 'pendolare') => startRun({ seed, cls }),
    show,
    view: () => engine.view(st),
    bot: null,
    /** Plays the simulator's bot for `n` commands (or until something happens). */
    botSteps(n = 1, stopOn = null) {
      if (!this.bot) this.bot = engine.bot({ seed: `${st.seed}:bot` });
      for (let i = 0; i < n && st && !st.end; i++) {
        const cmd = this.bot.decide(st);
        const before = st.time;
        if (!play(cmd) || st.time === before) play({ t: 'wait' });
        if (stopOn && stopOn(st)) break;
      }
      return st;
    },
    setLang(l) { settings.lang = l; applyLang(); },
    /** Where a cell of the player's level is on the page (CSS pixels), for scripted taps. */
    cellCenter(x, y) {
      if (!cam) return null;
      const r = $('#map').getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
      return { x: r.left + ((x + 0.5) * cam.span - cam.cx) / dpr, y: r.top + ((y + 0.5) * cam.span - cam.cy) / dpr };
    },
    openBoard, openBag, openMenu, closeDialog, toast,
    unlockClasses() { card.classes = G.classes.map((c) => c.id); card.points = 400; card.total = Math.max(card.total, 600); saveCard(); },
  };
}

boot().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;padding:16px;white-space:pre-wrap">${esc(e.stack || e.message)}</pre>`);
  window.WavedashHook?.ready();
});

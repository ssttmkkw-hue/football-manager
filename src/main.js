// 观赛模式主程序：渲染循环、回放、转播 HUD
import { view, IS_TOUCH } from './orient.js';
import * as THREE from '../lib/three.module.js';
import { DT, clamp, angDiff } from './sim/util.js';
import { step, NFIG, PF, F_BALL, FRAME_LEN } from './sim/engine.js';
import { newMatch } from './sim/flow.js';
import { CLUBS, pickKits } from './sim/teams.js';
import { CLASSICS } from './sim/classics.js';
import { buildStadium } from './gfx/stadium.js';
import { buildFigures } from './gfx/figures.js';
import { CamRig } from './gfx/cameras.js';
import { Sfx } from './audio.js';
import { initManager } from './mgr/ui.js';
import { tick as mdTick, result as mdResult } from './mgr/matchday.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 1.5 : 2));        // 手机上压一点分辨率，省电不卡
const camera = new THREE.PerspectiveCamera(25, 1, 0.5, 700);
const rig = new CamRig(camera);
const sfx = new Sfx();

let scene = null, stadium = null, figures = null, M = null, kits = null, ui = ['#fff', '#fff'];
// 界面里用的队色：太暗的球衣颜色在深色面板上看不见，换成浅灰
function uiColor(hex) { const n = parseInt(hex.slice(1), 16), l = 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); return l < 60 ? '#aab3c2' : hex; }
let md = null, mdDone = null, mgr = null;        // 经理模式的比赛日（友谊赛时为 null）
let mode = 'menu';            // menu | live | replay | card
let paused = false, speed = 1, acc = 0, time = 0, snapAt = 0, hudN = 0;
const sel = { home: 0, away: 1, style: 1 };

// —— 回放缓冲 ——
const RECN = 1500;
const rec = Array.from({ length: RECN }, () => new Float32Array(FRAME_LEN));
const recTick = new Int32Array(RECN).fill(-1);
const tmp = new Float32Array(FRAME_LEN);
let rp = null;
const CAM_NAME = { behind: '门后机位', low: '场边低机位', follow: '射门人身后', high: '高空跟随' };

function resize() {
  const w = view.w, h = view.h;            // #app 的尺寸（手机被强制转屏时宽高和窗口相反）
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  rig.aspectK = clamp(1.55 / camera.aspect, 1, 1.75);
}
window.addEventListener('appresize', resize);

function disposeScene() {
  if (!scene) return;
  scene.traverse((o) => {
    if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); }
  });
  renderer.renderLists.dispose();
}

function setup(seed, ext) {
  disposeScene();
  const home = ext ? ext.clubs[0] : CLUBS[sel.home], away = ext ? ext.clubs[1] : CLUBS[sel.away];
  kits = pickKits(home, away);
  ui = [uiColor(kits[0].shirt), uiColor(kits[1].shirt)];
  M = ext ? ext.M : newMatch({ home, away, style: sel.style, seed });
  scene = new THREE.Scene();
  stadium = buildStadium(scene, [kits[0].shirt, kits[1].shirt]);
  figures = buildFigures(scene, kits, M.teams);
  recTick.fill(-1); rp = null; acc = 0;
  for (let i = 0; i < 6; i++) step(M);
  M.events.length = 0;
  rig.snap();
  // HUD 初始化
  document.documentElement.style.setProperty('--c0', ui[0]);
  document.documentElement.style.setProperty('--c1', ui[1]);
  $('#bug .home span').textContent = home.short; $('#bug .away span').textContent = away.short;
  $('#bug .home i').style.background = ui[0]; $('#bug .away i').style.background = ui[1];
  $('#s0').textContent = '0'; $('#s1').textContent = '0';
  $('#tab-log').innerHTML = ''; $('#comm').innerHTML = '';
  ['#premon', '#passCount', '#classic', '#goal', '#carrier', '#cardBanner'].forEach((s) => $(s).classList.remove('show'));
  redPips();
  document.body.classList.remove('replay');
  buildClassicsTab();
}

// —— 事件 → 画面/声音/HUD ——
function addComm(text, level) {
  const box = $('#comm');
  [...box.children].forEach((p) => p.classList.add('old'));
  while (box.children.length > 1) box.firstChild.remove();
  const p = el('p', level ? 'l' + level : '');
  p.textContent = text; box.appendChild(p);
  const born = time; p.dataset.t = born;
}
function addLog(e) {
  const d = el('div', 'ev' + (e.team >= 0 ? ' t' + e.team : '') + (e.icon === '★' ? ' star' : ''));
  d.innerHTML = `<time>${e.min}'</time><span>${e.icon}</span><span></span>`;
  d.lastChild.textContent = e.text;
  const box = $('#tab-log'); box.prepend(d);
}
function doCut() {
  const f = $('#fade'); f.classList.add('on');
  setTimeout(() => f.classList.remove('on'), 170);
  snapAt = time + 0.09; rig.snap(); figures.resetTrail();
}
function wipe() { const w = $('#wipe'); w.classList.remove('go'); void w.offsetWidth; w.classList.add('go'); }

let goalTimer = 0, classicTimer = 0;
function onGoal(e) {
  const s = $(e.team === 0 ? '#s0' : '#s1');
  $('#s0').textContent = e.score[0]; $('#s1').textContent = e.score[1];
  s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump');
  const g = $('#goal');
  g.style.setProperty('--tc', kits[e.team].shirt);
  g.querySelector('.who').textContent = `${e.num} ${e.scorer} · ${e.min}'`;
  g.classList.remove('show'); void g.offsetWidth; g.classList.add('show');
  clearTimeout(goalTimer); goalTimer = setTimeout(() => g.classList.remove('show'), 3000);
  stadium.setExcite(1.25); rig.shake = 0.55;
  if (e.classic) {
    const c = $('#classic');
    c.querySelector('b').textContent = e.classic.title; c.querySelector('span').textContent = e.classic.sub;
    clearTimeout(classicTimer);
    classicTimer = setTimeout(() => { c.classList.add('show'); classicTimer = setTimeout(() => c.classList.remove('show'), 14000); }, 2600);
    const row = document.querySelector(`.cl[data-k="${e.classic.key}"]`); if (row) row.classList.add('seen');
  }
}
let cardBannerTimer = 0;
function onCard(e) {
  const c = $('#cardBanner'), red = e.color === 'red';
  c.className = red ? 'red' : 'yellow';
  c.style.setProperty('--tc', ui[e.team]);
  c.querySelector('b').textContent = `${e.num} ${e.name}`;
  c.querySelector('span').textContent = `${red ? (e.second ? '两黄变一红 · 罚下' : '红牌 · 罚下') : '黄牌'} · ${e.why} · ${e.min}'`;
  void c.offsetWidth; c.classList.add('show');
  clearTimeout(cardBannerTimer); cardBannerTimer = setTimeout(() => c.classList.remove('show'), red ? 4200 : 2800);
  stadium.setExcite(red ? 1.0 : 0.6);
  if (red) rig.shake = 0.2;
}
// 比分牌上队名旁边的小红牌：这支球队被罚下了几个人
function redPips() {
  [0, 1].forEach((t) => { $(`#bug .${t ? 'away' : 'home'} u`).innerHTML = '<s></s>'.repeat(11 - M.teams[t].men); });
}
function handleEvents() {
  let block = false;
  for (const e of M.events) {
    switch (e.type) {
      case 'say': addComm(e.text, e.level); break;
      case 'log': addLog(e); break;
      case 'kick': sfx.play('kick', e.power); break;
      case 'shot': stadium.setExcite(0.5); break;
      case 'ooh': stadium.setExcite(0.6); break;
      case 'save': sfx.play('save'); stadium.setExcite(0.75); break;
      case 'post': sfx.play('post'); stadium.setExcite(0.8); rig.shake = 0.3; break;
      case 'net': sfx.play('net'); break;
      case 'tackle': sfx.play('tackle'); break;
      case 'whistle': case 'whistle2': sfx.play(e.type); break;
      case 'cut': doCut(); break;
      case 'goal': onGoal(e); break;
      case 'card': onCard(e); break;
      case 'sentOff': redPips(); break;
      case 'classicStart': {
        $('#premon').textContent = md ? 'SSR · 这一幕，似曾相识' : '这一幕，似曾相识';
        $('#classic small').textContent = md ? 'SSR · 名场面达成' : '名场面达成';
        $('#premon').classList.add('show');
        const b = document.querySelector(`.cl[data-k="${e.key}"] button`); if (b) { b.classList.remove('q'); b.textContent = '点播'; }
        break;
      }
      case 'classicEnd': $('#premon').classList.remove('show'); break;
      case 'passCount': {
        const pc = $('#passCount');
        if (e.n < 0) pc.classList.remove('show');
        else { pc.classList.add('show'); const b = pc.querySelector('b'); b.textContent = e.n; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
        break;
      }
      case 'replay': startReplay(e); block = true; break;
      case 'summary': showSummary(e); block = true; break;
    }
  }
  M.events.length = 0;
  return block;
}

// —— 回放 ——
function recAt(t) { const i = ((t % RECN) + RECN) % RECN; return recTick[i] === t ? rec[i] : null; }
function startReplay(e) {
  const to = Math.min(e.to, M.tick - 1);
  const from = Math.max(e.from, to - (RECN - 20), M.tick - RECN + 4);
  const key = e.keys.length ? e.keys[e.keys.length - 1] : to - 90;
  const kf = recAt(key) || recAt(from) || M.frame;
  const cams = e.cams || [['behind', 'low', 'follow'][(Math.random() * 3) | 0]];
  const near = (t) => e.keys.some((k) => t > k - 22 && t < k + 36);
  const passes = cams.map((cam, i) => i === 0
    ? { cam, from, to, speed: (t) => (t < key - 150 ? 1 : near(t) ? 0.25 : 0.62) }
    : { cam, from: Math.max(from, key - 120), to, speed: () => 0.45 });
  rp = { passes, i: 0, t: passes[0].from, info: { dir: e.dir, origin: { x: kf[F_BALL], z: kf[F_BALL + 2] } } };
  mode = 'replay';
  document.body.classList.add('replay');
  $('#replayTag span').textContent = CAM_NAME[cams[0]];
  wipe(); rig.snap(); figures.resetTrail();
}
function endReplay() {
  if (!rp) return;
  rp = null; mode = 'live';
  document.body.classList.remove('replay');
  $('#classic').classList.remove('show');
  wipe(); rig.snap(); figures.resetTrail();
}
function advanceReplay(dt) {
  const p = rp.passes[rp.i];
  rp.t += dt * 60 * p.speed(rp.t);
  if (rp.t >= p.to) {
    rp.i++;
    if (rp.i >= rp.passes.length) { endReplay(); return; }
    rp.t = rp.passes[rp.i].from;
    $('#replayTag span').textContent = CAM_NAME[rp.passes[rp.i].cam];
    wipe(); rig.snap(); figures.resetTrail();
  }
}
function replayFrame() {
  const t0 = Math.floor(rp.t), a = recAt(t0), b = recAt(t0 + 1) || a, u = rp.t - t0;
  if (!a) return M.frame;
  for (let i = 0; i < FRAME_LEN; i++) tmp[i] = a[i] + (b[i] - a[i]) * u;
  for (let i = 0; i < NFIG; i++) {
    const o = i * PF + 2; tmp[o] = a[o] + angDiff(a[o], b[o]) * u;
    const w = i * PF + 7; tmp[w] = a[w] + angDiff(a[w], b[w]) * u;
  }
  for (let i = 4; i < 14; i++) tmp[F_BALL + i] = a[F_BALL + i];
  for (let i = 0; i < NFIG; i++) tmp[i * PF + 3] = a[i * PF + 3];
  for (const i of [7, 10]) if (b[F_BALL + i] >= a[F_BALL + i]) tmp[F_BALL + i] = a[F_BALL + i] + (b[F_BALL + i] - a[F_BALL + i]) * u;
  return tmp;
}

// —— 中场 / 终场 ——
let cardTimer = 0;
function showSummary(e) {
  mode = 'card';
  const box = $('#summary');
  const pos = e.stats[0].possTicks + e.stats[1].possTicks || 1, p0 = Math.round((e.stats[0].possTicks / pos) * 100);
  const gl = [0, 1].map((t) => e.goals.filter((g) => g.team === t).map((g) => `${g.name} ${g.min}'${g.classic ? ` <em>★${g.classic}</em>` : ''}`).join('<br>') || '—');
  const row = (name, a, b, wa = a, wb = b) => `<div class="st"><h4><b>${a}</b><span>${name}</span><b>${b}</b></h4><div class="bar"><i style="flex:${Math.max(0.02, wa)};background:${ui[0]}"></i><i style="flex:${Math.max(0.02, wb)};background:${ui[1]}"></i></div></div>`;
  box.innerHTML = `<div class="card"><h3>${e.kind === 'half' ? '中场休息' : '全场结束'}</h3>
    <div class="big"><span>${e.names[0]}</span><b>${e.score[0]} - ${e.score[1]}</b><span>${e.names[1]}</span></div>
    <div class="gl"><div>${gl[0]}</div><div>${gl[1]}</div></div>
    ${row('控球率 %', p0, 100 - p0)}${row('射门', e.stats[0].shots, e.stats[1].shots)}${row('射正', e.stats[0].onTarget, e.stats[1].onTarget)}${row('传球', e.stats[0].passes, e.stats[1].passes)}${row('反击', e.stats[0].counters, e.stats[1].counters)}${row('黄牌 / 红牌', e.stats[0].yellow + ' / ' + e.stats[0].red, e.stats[1].yellow + ' / ' + e.stats[1].red, e.stats[0].yellow + e.stats[0].red * 2, e.stats[1].yellow + e.stats[1].red * 2)}
    <div class="acts">${md ? (e.kind === 'half' ? mgr.halfHtml() : '<button class="pri" data-a="report">赛后总结</button>') : e.kind === 'half' ? '<button class="pri" data-a="go">继续下半场</button>' : '<button class="pri" data-a="again">再来一场</button><button data-a="menu">重选对阵</button>'}</div></div>`;
  box.classList.remove('hidden');
  clearTimeout(cardTimer);
  if (e.kind === 'half' && !md) cardTimer = setTimeout(closeCard, 9000);
}
function closeCard() { clearTimeout(cardTimer); $('#summary').classList.add('hidden'); if (mode === 'card') mode = 'live'; }
$('#summary').addEventListener('click', (ev) => {
  const tk = ev.target.closest('[data-talk]');
  if (tk && md) {        // 中场训话
    const msg = mgr.talk(tk.dataset.talk);
    $('#summary .acts').innerHTML = `<div class="talk"><p class="res">${msg}</p><div><button class="pri" data-a="go">继续下半场</button></div></div>`;
    return;
  }
  const a = ev.target.dataset && ev.target.dataset.a;
  if (a === 'report') finishCareerMatch();
  else if (a === 'go') closeCard();
  else if (a === 'again') { $('#summary').classList.add('hidden'); startMatch(); }
  else if (a === 'menu') { $('#summary').classList.add('hidden'); toMenu(); }
});

// —— 主循环 ——
function advance(dt) {
  time += dt;
  if (paused) return;
  if (mode === 'live') {
    acc += dt * speed;
    let n = 0;
    while (acc >= DT && n++ < 16) {
      acc -= DT;
      step(M);
      if (md) mdTick(md);
      const t = M.tick - 1, i = t % RECN;
      rec[i].set(M.frame); recTick[i] = t;
      if (handleEvents()) { acc = 0; break; }
    }
    if (acc > DT * 16) acc = 0;
  } else if (mode === 'replay') advanceReplay(dt);
}

function hud(f) {
  if (mode === 'menu') return;
  const half = M.half === 1 ? 2700 : 5400, base = Math.min(M.clock, half), ex = M.clock - base;
  const mm = Math.floor(base / 60), ss = Math.floor(base % 60);
  $('#clock').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` + (ex > 0 ? ` +${Math.floor(ex / 60) + 1}` : '');
  $('#half').textContent = M.done ? '终场' : M.half === 1 ? '上半场' : '下半场';
  const own = Math.round(f[F_BALL + 5]), c = $('#carrier');
  if (own >= 0 && own < 22 && mode !== 'replay') {
    const p = M.figs[own];
    c.classList.add('show'); c.querySelector('b').textContent = p.num; c.querySelector('span').textContent = p.name; c.querySelector('i').style.background = ui[own < 11 ? 0 : 1];
  } else c.classList.remove('show');
  const cm = $('#comm').lastElementChild;
  if (cm && time - +cm.dataset.t > 7) cm.classList.add('old');
  if (hudN++ % 30 === 0) statsTab();
  if (md && hudN % 20 === 0) mgr.coachUpdate();
}
function statsTab() {
  const s = M.stats, pos = s[0].possTicks + s[1].possTicks || 1, p0 = Math.round((s[0].possTicks / pos) * 100);
  const row = (name, a, b, wa = a, wb = b) => `<div class="st"><h4><b>${a}</b><span>${name}</span><b>${b}</b></h4><div class="bar"><i style="flex:${Math.max(0.02, wa)};background:${ui[0]}"></i><i style="flex:${Math.max(0.02, wb)};background:${ui[1]}"></i></div></div>`;
  $('#tab-stats').innerHTML = `<div class="st"><h4><b>${M.teams[0].name}</b><span></span><b>${M.teams[1].name}</b></h4></div>` +
    row('控球率 %', p0, 100 - p0) + row('射门', s[0].shots, s[1].shots) + row('射正', s[0].onTarget, s[1].onTarget) + row('传球', s[0].passes, s[1].passes) + row('角球', s[0].corners, s[1].corners) + row('反击', s[0].counters, s[1].counters) + row('越位', s[0].offsides, s[1].offsides) + row('犯规', s[0].fouls, s[1].fouls) +
    row('黄牌', s[0].yellow, s[1].yellow) + row('红牌', s[0].red, s[1].red) + row('场上人数', M.teams[0].men, M.teams[1].men);
}
function buildClassicsTab() {
  const box = $('#tab-classics'); box.innerHTML = '<p class="tip">比赛中会随机上演。点「点播」则安排在下一次进攻回合，哪一队拿球就由哪一队演绎。</p>';
  for (const c of CLASSICS) {
    const d = el('div', 'cl'); d.dataset.k = c.key;
    d.innerHTML = `<b>${c.title}</b><small>${c.sub}</small><button>点播</button>`;
    d.querySelector('button').addEventListener('click', (ev) => {
      if (!M || mode === 'menu' || M.done) return;
      box.querySelectorAll('button.q').forEach((b) => { b.classList.remove('q'); b.textContent = '点播'; });
      M.queue = [c.key]; ev.target.classList.add('q'); ev.target.textContent = '已排队';
    });
    box.appendChild(d);
  }
}

function render(dt) {
  const f = mode === 'replay' && rp ? replayFrame() : M.frame;
  figures.apply(f, dt);
  for (let i = 0; i < 2; i++) stadium.nets[i].update(f[F_BALL + 7 + i * 3], f[F_BALL + 8 + i * 3], f[F_BALL + 9 + i * 3]);
  if (snapAt && time >= snapAt) { rig.snap(); snapAt = 0; }
  if (mode === 'menu') {
    const a = time * 0.05 + 0.6;
    camera.position.set(Math.sin(a) * 92, 30 + Math.sin(time * 0.11) * 6, Math.cos(a) * 78);
    camera.lookAt(0, 2, 0);
    if (camera.fov !== 38) { camera.fov = 38; camera.updateProjectionMatrix(); }
  } else if (mode === 'replay' && rp) rig.replay(rp.passes[rp.i].cam, f, rp.info, dt);
  else rig.live(f, M.cam, dt);
  stadium.setExcite(mode === 'menu' ? 0.06 : 0.1 + 0.24 * clamp((Math.abs(f[F_BALL]) - 24) / 26, 0, 1));
  sfx.crowd(Math.min(1, stadium.update(time, dt)));
  renderer.render(scene, camera);
  hud(f);
}

let last = performance.now(), manual = false;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!manual && !view.blocked) { advance(dt); render(dt); }      // 手机竖屏时整场比赛暂停
  requestAnimationFrame(loop);
}

// —— 菜单与控制 ——
function startMatch(seed, ext) {
  setup(seed, ext);
  document.body.classList.toggle('career', !!ext);
  $('#bMenu').textContent = ext ? '快速打完' : '重选对阵';
  showTab(ext ? 'coach' : 'log');
  if (ext && !view.cmp) $('#side').classList.remove('closed');
  if (view.cmp) $('#side').classList.add('closed');          // 手机上指挥面板默认收起，点「面板」滑出来
  $('#menu').classList.add('hidden'); $('#hud').classList.remove('hidden');
  mode = 'live'; paused = false; $('#bPause').textContent = '暂停';
  sfx.start();
  doCut();
}
function toMenu() {
  mode = 'menu'; $('#menu').classList.remove('hidden'); $('#hud').classList.add('hidden'); $('#summary').classList.add('hidden');
  document.body.classList.remove('replay', 'career');
}
// 经理模式：终场后把结果交还给俱乐部界面
function finishCareerMatch() {
  if (!md) return;
  const r = mdResult(md), cb = mdDone;
  md = null; mdDone = null; rp = null;
  mode = 'menu'; $('#hud').classList.add('hidden'); $('#summary').classList.add('hidden');
  document.body.classList.remove('replay', 'career');
  cb(r);
}
// 经理模式：不看了，直接打完（按当前战术，剩下的时间没人指挥）
function fastForward() {
  if (!md || M.done) return;
  if (rp) endReplay();
  $('#summary').classList.add('hidden'); clearTimeout(cardTimer); mode = 'live';
  let n = 0, fin = null;
  while (!M.done && n++ < 600000) {
    step(M); mdTick(md);
    for (const e of M.events) {
      if (e.type === 'log') addLog(e);
      else if (e.type === 'goal') { $('#s0').textContent = e.score[0]; $('#s1').textContent = e.score[1]; }
      else if (e.type === 'sentOff') redPips();
      else if (e.type === 'summary' && e.kind === 'full') fin = e;
    }
    M.events.length = 0;
  }
  recTick.fill(-1); acc = 0; rig.snap(); figures.resetTrail();
  ['#premon', '#passCount', '#classic', '#goal', '#cardBanner'].forEach((q) => $(q).classList.remove('show'));
  if (fin) showSummary(fin);
}
function showTab(t) {
  $('#side nav').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
  ['coach', 'log', 'stats', 'classics'].forEach((k) => { $('#tab-' + k).hidden = k !== t; });
}
function buildMenu() {
  for (const [id, key] of [['#pickHome', 'home'], ['#pickAway', 'away']]) {
    const box = $(id);
    CLUBS.forEach((c, i) => {
      const ovr = Math.round((c.rating.att + c.rating.mid + c.rating.def + c.rating.gk) / 4);
      const b = el('button', '', `<i style="background:${c.kit.shirt}"></i><span>${c.name}</span><em>${ovr}</em>`);
      b.addEventListener('click', () => { sel[key] = i; syncMenu(); });
      box.appendChild(b);
    });
  }
  $('#style').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    sel.style = +b.dataset.v;
    $('#style').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#bStart').addEventListener('click', () => startMatch());
  syncMenu();
}
function syncMenu() {
  $('#pickHome').querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i === sel.home); b.disabled = i === sel.away; });
  $('#pickAway').querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i === sel.away); b.disabled = i === sel.home; });
}
function setSpeed(v) { speed = v; $('#speed').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.s === v)); }
function togglePause() { paused = !paused; $('#bPause').textContent = paused ? '继续' : '暂停'; }

$('#bPause').addEventListener('click', togglePause);
$('#speed').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) setSpeed(+b.dataset.s); });
$('#bSkip').addEventListener('click', endReplay);
$('#bSound').addEventListener('click', (ev) => { sfx.setOn(!sfx.on); ev.target.textContent = '声音：' + (sfx.on ? '开' : '关'); });
$('#bPanel').addEventListener('click', () => $('#side').classList.toggle('closed'));
$('#gl').addEventListener('click', () => { if (view.cmp) $('#side').classList.add('closed'); });      // 手机上点球场空白处收起面板
$('#bMenu').addEventListener('click', () => (md ? fastForward() : toMenu()));
$('#side nav').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (b) showTab(b.dataset.tab);
});
window.addEventListener('keydown', (ev) => {
  if (mode === 'menu') return;
  if (ev.code === 'Space') { ev.preventDefault(); togglePause(); }
  else if (ev.key === '1') setSpeed(1); else if (ev.key === '2') setSpeed(2); else if (ev.key === '4' || ev.key === '3') setSpeed(4);
  else if (ev.key === 's' || ev.key === 'S') endReplay();
  else if (ev.key === 'p' || ev.key === 'P') $('#side').classList.toggle('closed');
});

if (view.w < 1360) $('#side').classList.add('closed');
buildMenu();
mgr = initManager({ play(m, done) { md = m; mdDone = done; startMatch(undefined, m); } });
resize();
setup(7);
requestAnimationFrame(loop);

// 调试/测试钩子：Browser 面板隐藏时 rAF 不跑，可用 __fm.tick(秒) 手动推进
window.__fm = {
  get M() { return M; }, get mode() { return mode; }, get mgr() { return mgr; }, get md() { return md; }, fastForward, finishCareerMatch, set manual(v) { manual = v; }, get manual() { return manual; },
  until(fn, max = 30) { let n = 0; while (!fn(M) && n++ < max * 60) advance(1 / 60); render(1 / 60); return this.state(); },
  start(h = 0, a = 1, style = 1, seed) { sel.home = h; sel.away = a; sel.style = style; syncMenu(); startMatch(seed); },
  tick(sec = 1) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) advance(1 / 60); render(1 / 60); return this.state(); },
  view(px, py, pz, lx, ly, lz, fov = 30) { render(1 / 60); camera.position.set(px, py, pz); camera.lookAt(lx, ly, lz); camera.fov = fov; camera.updateProjectionMatrix(); renderer.render(scene, camera); rig.snap(); },
  near(fov = 22, h = 2.2, d = 9) { const b = M.ball; this.view(b.x + d * 0.3, h, b.z + d, b.x, Math.max(1, b.y * 0.7), b.z, fov); },
  play(key) { M.queue = [key]; }, skip: endReplay, setSpeed, win(v) { M.forceWin = v; },
  state() { const b = M.ball; return { mode, tick: M.tick, clock: Math.round(M.clock), score: M.score.join('-'), owner: b.owner ? b.owner.name : null, ball: [b.x.toFixed(1), b.y.toFixed(1), b.z.toFixed(1)], rp: rp ? { i: rp.i, t: Math.round(rp.t) } : null }; },
};

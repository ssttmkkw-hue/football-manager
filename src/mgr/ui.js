// 经理模式界面：俱乐部办公室（总览 / 阵容 / 战术 / 转会 / 联赛）、比赛日流程、教练席
import { CLUBS } from '../sim/teams.js';
import * as K from './career.js';
import { createMatchDay, runToEnd, roundList, sub, setTac, teamTalk, onPitch, useGim, banned } from './matchday.js';
import { KINDS } from '../sim/kinds.js';
import { TAC, TRAITS, IDENT, POS_NAME, GIM, FORMS, FORM_KEYS, formOf, slotCls, slotName, formEdge } from './data.js';
import { LEG } from '../sim/legends.js';
import { CLASSIC_MAP } from '../sim/classics.js';
const sigText = (L) => (L.sig || []).map((k) => `「${CLASSIC_MAP[k].title}」`).join('');

const SAVE = 'fm_career_v1', STYLE = 1.15;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wan = (n) => `${Math.round(n).toLocaleString('en-US')} 万`;
const SHORT = { men: ['死守', '偏守', '均衡', '偏攻', '全攻'], pas: ['长传', '均衡', '短传'], prs: ['收缩', '正常', '高压'], foc: ['中路', '均衡', '边路'] };
// 阵型槽位在示意球场上的位置（百分比）
const slotXY = (form, n) => { const s = formOf(form).slots[n]; return [50 + (s[3] / 27) * 41, 90 - ((s[2] + 49) / 55) * 77]; };
const POS1 = { GK: '门', DF: '卫', MF: '中', FW: '锋' };
const TRAIN = { rest: ['恢复', '全队体能多回 12'], att: ['进攻演练', '下一场进攻 +1.5，体能少回 4'], def: ['防守演练', '下一场防守 +1.5，体能少回 4'], youth: ['带年轻人', '年轻球员成长更快'] };

export function initManager(api) {
  let C = null, tab = 'home', sel = null, sqSort = 'role', trTab = 'buy', mk = { pos: 'ALL', src: 'all', age: 'all', afford: true, sort: 'better' }, md = null, me = 0, pending = null, outSel = null, sig = '';
  const office = $('#office'), modalBox = $('#modal');
  const info = (id) => K.clubInfo(id);
  const mine = () => C.clubs[C.clubId];
  const uiCol = (hex) => { const n = parseInt(hex.slice(1), 16), l = 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); return l < 60 ? '#aab3c2' : hex; };

  // —— 存档 ——
  function save() { try { localStorage.setItem(SAVE, JSON.stringify(C)); } catch (e) { /* 存不了就算了 */ } }
  function load() { try { const s = localStorage.getItem(SAVE); if (!s) return null; const c = JSON.parse(s); return c && c.v === 1 ? K.migrate(c) : null; } catch (e) { return null; } }
  function homeHint() {
    const s = load();
    $('#bCareer b').textContent = s ? '继续生涯' : '经理生涯';
    $('#careerHint').textContent = s ? `${info(s.clubId).name} · 第 ${s.season} 赛季 · ${s.phase === 'end' ? '赛季结束' : `第 ${s.round + 1} 轮`}` : '执教一家俱乐部：买卖球员、排兵布阵、场边指挥';
    $('#bNew').classList.toggle('hidden', !s);
  }
  function showPanel(id) { ['mHome', 'mFriendly', 'mPick'].forEach((k) => $('#' + k).classList.toggle('hidden', k !== id)); }

  // —— 选俱乐部 ——
  function pickScreen() {
    const seed = (Math.random() * 1e9) | 0, P = K.newCareer('ember', seed);
    const order = CLUBS.map((c) => c.id).sort((a, b) => K.strength(P, b) - K.strength(P, a));
    $('#pickClubs').innerHTML = order.map((id, i) => {
      const c = info(id), t = IDENT[id];
      return `<button data-club="${id}" data-seed="${seed}"><i style="background:${c.kit.shirt}"></i><b>${c.name}</b><em>${i < 2 ? '豪门 · 容易' : i < 5 ? '中游 · 普通' : '弱旅 · 困难'}</em>
        <span>实力 <u>${K.strength(P, id).toFixed(0)}</u>　资金 <u>${wan(P.clubs[id].money)}</u></span><span>目标：${K.goalText(K.goalFor(P, id))}</span><span class="dim">传统：${SHORT.men[t.men]} · ${SHORT.pas[t.pas]} · ${SHORT.foc[t.foc]}</span></button>`;
    }).join('');
    showPanel('mPick');
  }

  // —— 办公室 ——
  function openOffice() { $('#menu').classList.add('hidden'); office.classList.remove('hidden'); tab = 'home'; sel = null; render(); flow(); }
  function exitOffice() { save(); office.classList.add('hidden'); closeModal(); $('#menu').classList.remove('hidden'); showPanel('mHome'); homeHint(); }
  function modal(html, cls = '') { modalBox.innerHTML = `<div class="mcard ${cls}">${html}</div>`; modalBox.classList.remove('hidden'); }
  function closeModal() { modalBox.classList.add('hidden'); modalBox.innerHTML = ''; }
  function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }

  const dot = (m) => `<i class="mor m${m >= 72 ? 3 : m >= 52 ? 2 : m >= 38 ? 1 : 0}" title="士气 ${Math.round(m)}"></i>`;
  const bar = (v, st) => `<em class="bar" title="体能 ${Math.round(v)}"><u ${st ? `data-st="${st}"` : ''} class="${v < 55 ? 'lo' : v < 72 ? 'mid' : ''}" style="width:${Math.round(v)}%"></u></em>`;
  const legTag = (p) => { const L = LEG[p.name]; return L ? `<s class="leg" title="${L.blurb}${L.sig ? '。招牌：' + sigText(L) : ''}">${L.sig ? '★传奇' : '传奇'}</s>` : ''; };
  const posTag = (p) => `<i class="pos ${p.pos}">${POS_NAME[p.pos]}</i>${p.alt ? `<i class="pos2 ${p.alt}" title="第二位置：${POS_NAME[p.alt]}">${POS1[p.alt]}</i>` : ''}`;
  const rtCls = (r) => (r >= 7.5 ? 'r3' : r >= 6.9 ? 'r2' : r >= 6.2 ? 'r1' : 'r0');
  const formTag = (p) => { const f = K.formOfP(p); if (f == null) return '<span class="dim">—</span>'; return `<b class="rt ${rtCls(f)}" title="最近 ${Math.min(3, p.rt.length)} 场平均评分；好状态能力 +，差状态能力 −">${f.toFixed(1)}</b>`; };
  const trait = (p) => legTag(p) + (p.trait ? `<s class="tr" title="${TRAITS[p.trait].tip}">${TRAITS[p.trait].name}</s>` : '');
  const status = (p) => (p.inj > 0 ? `<s class="bad">伤 ${p.inj} 轮</s>` : p.ban > 0 ? '<s class="bad">停赛</s>' : p.away > 0 ? `<s class="bad">特训 ${p.away} 轮</s>` : p.lent ? '<s class="bad">外租中</s>' : '') + (p.loan ? '<s class="ok">租借</s>' : '') + (p.listed ? '<s class="warn">挂牌</s>' : '');
  function potText(p, own) {
    if (p.age >= 24 || p.pot <= p.ovr) return '<span class="dim">已定型</span>';
    if (own) return `${p.pot}`;
    const f = 2 + (parseInt(p.id.slice(1), 10) % 3);
    return `${Math.max(p.ovr, p.pot - f)}–${Math.min(95, p.pot + f - 1)}`;
  }
  function ratingsHtml(r, lab = ['进攻', '中场', '防守', '门将']) { return `<div class="rts">${['att', 'mid', 'def', 'gk'].map((k, i) => `<span>${lab[i]}<b>${Math.round(r[k])}</b></span>`).join('')}</div>`; }
  function tacTags(t) { return `<span class="tags">${['men', 'pas', 'prs', 'foc'].map((k) => `<s>${TAC[k].opts[t[k]][0]}</s>`).join('')}</span>`; }
  const last5 = (cl) => `<span class="l5">${cl.last.map((x) => `<i class="${x}"></i>`).join('')}</span>`;

  function render() {
    if (!C) return;
    const c = info(C.clubId), cl = mine(), rk = K.rankOf(C, C.clubId), fx = K.nextFixture(C);
    $('#oBar').innerHTML = `<i class="crest" style="background:${c.kit.shirt}"></i><b>${c.name}</b><span>第 ${C.season} 赛季 · ${C.phase === 'end' ? '赛季结束' : `第 ${C.round + 1} / ${K.ROUNDS} 轮`}</span>
      <span>联赛第 <u>${rk}</u></span><span>资金 <u class="${cl.money < 0 ? 'neg' : ''}">${wan(cl.money)}</u></span>
      <span title="董事会信心">董事会 <em class="bar conf"><u class="${C.board.conf < 30 ? 'lo' : C.board.conf < 50 ? 'mid' : ''}" style="width:${C.board.conf}%"></u></em></span>
      <button data-act="exit">保存并退出</button>`;
    $('#oNav').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const iss = K.lineupIssues(C, C.clubId).length, nb = C.bids.length;
    $('#oNav [data-tab="squad"]').dataset.n = iss ? '!' : '';
    $('#oNav [data-tab="market"]').dataset.n = nb || '';
    $('#oNav [data-tab="club"]').dataset.n = C.youth && C.youth.left > 0 ? C.youth.left : '';
    $('#oBody').innerHTML = ({ home: vHome, squad: vSquad, tactic: vTactic, market: vMarket, club: vClub, league: vLeague })[tab]();
    $('#oFoot').innerHTML = fx ? `<span>下一场　<b>${fx.home ? '主场' : '客场'}</b> 对 <b>${info(fx.opp).name}</b>（第 ${K.rankOf(C, fx.opp)} 名）</span><button class="pri" data-act="matchday">比赛日 →</button>` : '<span>赛季已经结束</span><button class="pri" data-act="season">赛季总结 →</button>';
    save();
  }

  // —— 总览 ——
  function vHome() {
    const fx = K.nextFixture(C), tb = K.table(C);
    let next = '<div class="box"><h4>赛季结束</h4><p class="dim">点右下角查看赛季总结。</p></div>';
    if (fx) {
      const o = C.clubs[fx.opp], mr = K.lineRatings(C, C.clubId), or = K.lineRatings(C, fx.opp);
      const cmp = [['进攻', mr.att, or.def, '对方防守'], ['中场', mr.mid, or.mid, '对方中场'], ['防守', mr.def, or.att, '对方进攻'], ['门将', mr.gk, or.gk, '对方门将']]
        .map(([a, x, y, b]) => `<div class="cmp"><span>${a} <b>${Math.round(x)}</b></span><em><u style="width:${Math.max(4, Math.min(96, 50 + (x - y) * 5))}%"></u></em><span><b>${Math.round(y)}</b> ${b}</span></div>`).join('');
      const tips = K.scoutTip(C, fx.opp);
      next = `<div class="box next"><h4>下一场 · 第 ${C.round + 1} 轮 · ${fx.home ? '主场' : '客场'}</h4>
        <div class="vs2"><div><i class="crest" style="background:${info(C.clubId).kit.shirt}"></i><b>${info(C.clubId).name}</b>${last5(mine())}</div><span>VS</span><div><i class="crest" style="background:${info(fx.opp).kit.shirt}"></i><b>${info(fx.opp).name}</b>${last5(o)}</div></div>
        ${cmp}<h5>对手的打法 · ${formOf(o.tac.form).name}</h5>${tacTags(o.tac)}<ul class="tips">${tips.map((t) => `<li>${t}</li>`).join('') || '<li>对手打法中规中矩，没有明显的破绽。</li>'}</ul></div>`;
    }
    const train = `<div class="box"><h4>本周训练</h4><div class="seg wide">${Object.keys(TRAIN).map((k) => `<button data-act="train" data-v="${k}" class="${C.train === k ? 'on' : ''}">${TRAIN[k][0]}</button>`).join('')}</div><p class="dim">${TRAIN[C.train][1]}。</p></div>`;
    const table = `<div class="box"><h4>积分榜</h4><table class="tb mini">${tb.map((t) => `<tr class="${t.id === C.clubId ? 'me' : ''}"><td>${t.rank}</td><td><i class="crest s" style="background:${info(t.id).kit.shirt}"></i>${t.name}</td><td>${t.w + t.d + t.l}</td><td>${t.gd > 0 ? '+' : ''}${t.gd}</td><td><b>${t.pts}</b></td></tr>`).join('')}</table>
      <p class="dim">董事会目标：${K.goalText(C.board.goal)}</p></div>`;
    const feed = `<div class="box"><h4>消息</h4><div class="feed">${C.news.slice(0, 14).map((n) => `<p class="${n.k}"><time>S${n.s}·R${n.r}</time>${esc(n.t)}</p>`).join('')}</div></div>`;
    const yAlert = C.youth && C.youth.left > 0 ? `<div class="box alert" data-act="gotab" data-v="club"><b>青训营有 ${C.youth.list.filter((c) => !c.signed).length} 个新苗等你挑选</b><span>还能签 ${C.youth.left} 个，第 ${C.youth.until} 轮前有效 →</span></div>` : '';
    return `${yAlert}<div class="g2"><div>${next}${train}</div><div>${table}${feed}</div></div>`;
  }

  // —— 阵容 ——
  const selP = () => (sel && C.players[sel] && C.players[sel].club === C.clubId ? C.players[sel] : null);
  function chip(pid, n, form) {
    const [x, y] = slotXY(form, n), cls = slotCls(form, n), nm = slotName(form, n), sp = selP(), tac = mine().tac;
    let hint = '';
    if (sp && sp.id !== pid) { const pen = K.penOf(sp, cls); hint = `<em class="fitv ${pen === 0 ? 'g' : pen <= 2 ? 'y' : 'r'}" title="${esc(sp.name)} 踢这里的能力">${Math.round(K.effOvr(sp, cls, n, tac))}</em>`; }
    const p = C.players[pid];
    if (!p) return `<div class="chip empty ${sp ? 'tgt' : ''}" data-act="slot" data-n="${n}" style="left:${x}%;top:${y}%"><small>${nm}</small><b>空位</b>${hint}</div>`;
    const pen = K.penOf(p, cls), out = !K.avail(p), cap = mine().cap === pid;
    return `<div class="chip ${sel === pid ? 'on' : ''} ${pen > 2 ? 'wrong' : pen > 0 ? 'alt' : ''} ${out ? 'out' : ''} ${sp && sp.id !== pid ? 'tgt' : ''}" data-act="pick" data-id="${pid}" style="left:${x}%;top:${y}%">
      ${cap ? '<i class="cap" title="队长">C</i>' : ''}<small>${nm}</small><b>${esc(p.name)}</b><span><u>${Math.round(K.effOvr(p, cls, n, tac))}</u>${bar(p.fit)}${dot(p.mor)}</span>${status(p)}${hint}</div>`;
  }
  function vSquad() {
    const cl = mine(), form = cl.tac.form || '433', F = formOf(form), sq = K.squad(C, C.clubId), r = K.lineRatings(C, C.clubId);
    const slotOf = new Map(cl.lineup.map((pid, n) => [pid, n])), bench = K.benchOf(C, C.clubId), benchSet = new Set(bench);
    const iss = K.lineupIssues(C, C.clubId), p = selP();
    const grp = (q) => (slotOf.has(q.id) ? 0 : benchSet.has(q.id) ? 1 : 2), ord = { GK: 0, DF: 1, MF: 2, FW: 3 };
    const key = { role: (q) => [grp(q), slotOf.has(q.id) ? slotOf.get(q.id) : ord[q.pos] * 100 - q.ovr], ovr: (q) => [-q.ovr], form: (q) => [-(K.formOfP(q) ?? 0), -q.ovr], fit: (q) => [-q.fit, -q.ovr], age: (q) => [q.age, -q.ovr] }[sqSort];
    const rows = sq.slice().sort((a, b) => { const A = key(a), B = key(b); for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return A[i] - B[i]; return 0; });
    const roleCell = (q) => (slotOf.has(q.id) ? `<s class="ok">${slotName(form, slotOf.get(q.id))}</s>` : benchSet.has(q.id) ? '<s>替补</s>' : '<s class="dim2">预备队</s>');
    const tr = (q) => { const n = slotOf.get(q.id); let hint = ''; if (p && p.id !== q.id && n != null) { const cls = slotCls(form, n), pen = K.penOf(p, cls); hint = `<em class="fitv ${pen === 0 ? 'g' : pen <= 2 ? 'y' : 'r'}">${Math.round(K.effOvr(p, cls, n, cl.tac))}</em>`; }
      return `<tr class="${sel === q.id ? 'on' : ''} ${p && p.id !== q.id ? 'tgt' : ''} ${K.avail(q) ? '' : 'unav'}" data-act="pick" data-id="${q.id}"><td>${roleCell(q)}${hint}</td><td class="nm">${posTag(q)} ${esc(q.name)}${cl.cap === q.id ? '<i class="cap s">C</i>' : ''}${trait(q)}${status(q)}</td><td>${q.age}</td><td><b>${q.ovr}</b></td><td>${formTag(q)}</td><td>${bar(q.fit)}</td><td>${dot(q.mor)}</td></tr>`; };
    const detail = p ? (() => { const avg = K.avgRating(p), n = slotOf.get(p.id);
      return `<div class="box pcard"><h4>${esc(p.name)} ${posTag(p)}${cl.cap === p.id ? '<i class="cap s">C</i>' : ''}<button class="sm" data-act="unsel">取消选择</button></h4>
      <div class="kv"><span>年龄<b>${p.age}</b></span><span>能力<b>${p.ovr}</b></span><span>潜力<b>${potText(p, true)}</b></span><span>体能<b>${Math.round(p.fit)}</b></span><span>士气<b>${Math.round(p.mor)}</b></span><span>本季<b>${p.apps} 场 ${p.g} 球</b></span><span>平均评分<b>${avg ? avg.toFixed(2) : '—'}</b></span><span>身价<b>${wan(K.value(p))}</b></span></div>
      ${p.rt && p.rt.length ? `<div class="rtl"><span class="dim">最近 ${p.rt.length} 场评分</span>${p.rt.map((x) => `<b class="rt ${rtCls(x)}">${x.toFixed(1)}</b>`).join('')}</div>` : ''}
      ${LEG[p.name] ? `<p class="trt"><s class="leg">传奇</s>${LEG[p.name].blurb}。${LEG[p.name].sig ? `<br>招牌名场面 ${sigText(LEG[p.name])}：他在场上时，球队会优先上演，并由他亲自完成。` : ''}</p>` : ''}
      ${p.trait ? `<p class="trt"><s class="tr">${TRAITS[p.trait].name}</s>${TRAITS[p.trait].tip}</p>` : ''}
      <p class="dim hint">${n != null ? `现在踢「${slotName(form, n)}」。` : ''}再点场上或名单里的另一名球员，两人就会互换；点空位就把他放过去。场上每个位置旁的小数字是他踢那里的能力（绿=本位，黄=第二位置，红=不对口）。</p>
      <div class="acts"><button data-act="captain" data-id="${p.id}" ${cl.cap === p.id || n == null ? 'disabled' : ''}>${cl.cap === p.id ? '已是队长' : '设为队长'}</button><button data-act="list" data-id="${p.id}">${p.listed ? '取消挂牌' : '挂牌出售'}</button><button data-act="release" data-id="${p.id}">解约</button></div></div>`; })()
      : '<div class="box pcard"><h4>怎么排阵</h4><ul class="tips"><li>上面选一个<b>阵型</b>，首发会按新阵型自动重新站位。</li><li><b>点一名球员</b>，再点另一名（场上、名单里都行），两人互换；点空位把他放过去。</li><li>选中球员后，场上每个位置都会显示<b>他踢那里的能力</b>：绿色本位、黄色第二位置、红色不对口。</li><li><b>状态</b>是最近三场的平均评分，状态好的人能力会多一两点。体能低于 70 也会打折。</li></ul></div>';
    const sorts = [['role', '按位置'], ['ovr', '能力'], ['form', '状态'], ['fit', '体能'], ['age', '年龄']].map(([k, n]) => `<button data-act="sqsort" data-v="${k}" class="${sqSort === k ? 'on' : ''}">${n}</button>`).join('');
    return `<div class="g2 sq"><div><div class="box"><h4>阵型 <small>${F.name}</small><button class="sm" data-act="auto">自动排阵</button></h4>
      <div class="forms">${FORM_KEYS.map((k) => `<button data-act="form" data-v="${k}" class="${form === k ? 'on' : ''}">${FORMS[k].name}</button>`).join('')}</div>
      <p class="ftip">${F.tip}</p>${ratingsHtml(r)}
      ${iss.length ? `<p class="warnp">${iss.map((x) => `${slotName(form, x.n)}：${esc(x.why)}`).join('；')}</p>` : ''}
      <div class="pitch">${cl.lineup.map((pid, n) => chip(pid, n, form)).join('')}</div></div></div>
      <div>${detail}<div class="box"><h4>全队 ${sq.length} 人 <small>比赛日带能力最高的 7 名替补</small></h4><div class="seg sorts">${sorts}</div>
      <table class="tb sqt"><tr><th>位置</th><th>球员</th><th>龄</th><th>能</th><th>状态</th><th>体能</th><th></th></tr>${rows.map(tr).join('')}</table></div></div></div>`;
  }
  function pick(id) {
    if (sel && sel !== id && C.players[sel] && C.players[sel].club === C.clubId) {
      const L = mine().lineup, ia = L.indexOf(sel), ib = L.indexOf(id);
      if (ia >= 0 || ib >= 0) {
        if (ia >= 0 && ib >= 0) { L[ia] = id; L[ib] = sel; } else if (ia >= 0) L[ia] = id; else L[ib] = sel;
        const a = C.players[sel], b = C.players[id];
        toast(ia >= 0 && ib >= 0 ? `${a.name} 和 ${b.name} 互换了位置。` : `${ia >= 0 ? b.name : a.name} 进入首发，${ia >= 0 ? a.name : b.name} 下到替补。`);
        sel = null; K.autoCaptain(C, C.clubId); return;
      }
    }
    sel = sel === id ? null : id;
  }
  function putSlot(n) {
    const sp = selP(); if (!sp) return;
    const L = mine().lineup, ia = L.indexOf(sp.id);
    if (ia >= 0) L[ia] = null;
    L[n] = sp.id; sel = null; K.autoCaptain(C, C.clubId);
  }

  // —— 战术 ——
  function vTactic() {
    const t = mine().tac, r = K.lineRatings(C, C.clubId), fx = K.nextFixture(C);
    const F = formOf(t.form), edge = fx ? formEdge(t.form, C.clubs[fx.opp].tac.form) : null;
    const formBox = `<div class="box tg"><h4>阵型 <small>在「阵容」页换阵型、排首发</small></h4><div class="forms">${FORM_KEYS.map((k) => `<button data-act="form" data-v="${k}" class="${t.form === k ? 'on' : ''}">${FORMS[k].name}</button>`).join('')}</div><p>${F.tip}</p>
      ${edge ? `<h5>对 ${info(fx.opp).short} 的 ${formOf(C.clubs[fx.opp].tac.form).name}</h5><ul class="tips">${edge.notes.map((x) => `<li>${x}</li>`).join('') || '<li>两套阵型谁也不克制谁。</li>'}</ul>` : ''}</div>`;
    const groups = formBox + ['men', 'pas', 'prs', 'foc'].map((k) => `<div class="box tg"><h4>${TAC[k].name}</h4><div class="seg wide">${TAC[k].opts.map((o, i) => `<button data-act="tac" data-k="${k}" data-v="${i}" class="${t[k] === i ? 'on' : ''}">${o[0]}</button>`).join('')}</div><p>${TAC[k].opts[t[k]][1]}</p></div>`).join('');
    const look = [];
    look.push(t.men >= 3 ? '后卫线压过中线，边后卫频繁套边，前场人多。' : t.men <= 1 ? '全队退回本方半场，只留中锋在前面，断球后直接往前打。' : '阵型不前不后。');
    look.push(t.pas === 2 ? '后场开始耐心倒脚，三角传递找空当。' : t.pas === 0 ? '后场拿球不多停留，长传找中锋争第一落点，或者直接打对方身后。' : '长短结合。');
    if (t.prs === 2) look.push('前锋会扑抢对方后卫——注意看体能条，60 分钟后要换人。');
    look.push(t.foc === 2 ? '进攻多从边路发起：套边、下底、传中。' : t.foc === 0 ? '进攻多走中路：肋部直塞、撞墙、漏球。' : '');
    return `<div class="g2"><div>${groups}</div><div><div class="box"><h4>按当前战术算出的球队评分</h4>${ratingsHtml(r)}<p class="dim">进攻评分会按“进攻重点”给边锋或中锋不同的权重；比赛中体能下降会实时拉低评分。</p></div>
      <div class="box"><h4>这套打法在场上的样子</h4><ul class="tips">${look.filter(Boolean).map((x) => `<li>${x}</li>`).join('')}</ul><p class="dim">比赛中可以在右侧「指挥」面板随时改战术、换人。</p></div>
      ${fx ? `<div class="box"><h4>下一个对手：${info(fx.opp).name}</h4>${tacTags(C.clubs[fx.opp].tac)}<ul class="tips">${K.scoutTip(C, fx.opp).map((x) => `<li>${x}</li>`).join('') || '<li>没有明显的破绽。</li>'}</ul></div>` : ''}</div></div>`;
  }

  // —— 转会 ——
  const dlt = (d) => (d == null ? '<span class="dim">—</span>' : `<em class="dlt ${d > 0 ? 'up' : d < 0 ? 'dn' : ''}" title="和你同位置最弱的首发比">${d > 0 ? '+' : ''}${d}</em>`);
  const clubLine = (p) => (p.club ? `${info(p.club).short} · ${K.isStarter(C, p) ? '主力' : '替补'}` : '<span class="ok2">自由球员</span>');
  function vMarket() {
    const nb = C.bids.length, ns = C.short.filter((id) => C.players[id] && C.players[id].club !== C.clubId).length;
    const head = `<div class="seg">${[['buy', '求购'], ['short', `关注${ns ? `（${ns}）` : ''}`], ['sell', `出售与租借${nb ? `（${nb} 份报价）` : ''}`]].map(([k, n]) => `<button data-act="trtab" data-v="${k}" class="${trTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    const money = mine().money, wages = K.squad(C, C.clubId).reduce((a, p) => a + (p.lent ? Math.ceil(K.wage(p) / 2) : K.wage(p)), 0);
    const fin = `<div class="finbar"><span>资金 <b class="${money < 0 ? 'neg' : ''}">${wan(money)}</b></span><span>每轮工资 <b>${wan(wages)}</b></span><span>阵容 <b>${K.squad(C, C.clubId).length} / ${K.MAX_SQUAD}</b></span><span>租借来的 <b>${K.squad(C, C.clubId).filter((p) => p.loan).length} / ${K.MAX_LOAN}</b></span></div>`;
    if (trTab === 'sell') return head + fin + vSell();
    let ps = Object.values(C.players).filter((p) => p.club !== C.clubId);
    if (trTab === 'short') ps = ps.filter((p) => C.short.includes(p.id));
    else {
      ps = ps.filter((p) => (mk.pos === 'ALL' || p.pos === mk.pos) && (mk.src === 'all' || (mk.src === 'free') === (p.club === null)));
      if (mk.age !== 'all') ps = ps.filter((p) => (mk.age === 'young' ? p.age <= 21 : mk.age === 'prime' ? p.age >= 22 && p.age <= 29 : p.age >= 30));
      if (mk.afford) ps = ps.filter((p) => K.askOf(C, p) <= money);
    }
    const potV = (p) => (K.known(C, p) ? p.pot : (p.pot + p.ovr) / 2);
    const sorter = { ovr: (a, b) => b.ovr - a.ovr || a.age - b.age, pot: (a, b) => potV(b) - potV(a), value: (a, b) => (b.ovr - 60) / K.askOf(C, b) - (a.ovr - 60) / K.askOf(C, a), cheap: (a, b) => K.askOf(C, a) - K.askOf(C, b), better: (a, b) => (K.cmpStarter(C, b) ?? -99) - (K.cmpStarter(C, a) ?? -99) }[mk.sort];
    ps = ps.sort(sorter).slice(0, 60);
    const segs = (k, list) => `<div class="seg">${list.map(([v, n]) => `<button data-act="mk" data-k="${k}" data-v="${v}" class="${String(mk[k]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    const filt = trTab === 'short' ? `<p class="dim">在球员资料里点「关注」就会出现在这里，方便盯着价格和状态。</p>` : `<div class="filt">${segs('pos', [['ALL', '全部'], ['GK', '门将'], ['DF', '后卫'], ['MF', '中场'], ['FW', '前锋']])}${segs('src', [['all', '全部来源'], ['free', '自由球员'], ['club', '其他俱乐部']])}${segs('age', [['all', '全部年龄'], ['young', '21 岁以下'], ['prime', '22–29'], ['vet', '30 岁以上']])}<label class="chk"><input type="checkbox" data-act="afford" ${mk.afford ? 'checked' : ''}>只看买得起的</label></div>
      <div class="filt">排序 ${segs('sort', [['ovr', '能力'], ['better', '比我首发强'], ['pot', '潜力'], ['value', '性价比'], ['cheap', '便宜']])}</div>`;
    const row = (p) => { const why = K.cantBuy(C, p), star = C.short.includes(p.id);
      return `<tr data-act="pinfo" data-id="${p.id}"><td><button class="star ${star ? 'on' : ''}" data-act="short" data-id="${p.id}" title="关注">★</button></td><td class="nm">${posTag(p)} ${esc(p.name)}${trait(p)}<small class="cl">${clubLine(p)}</small></td><td>${p.age}</td><td><b>${p.ovr}</b></td><td>${potText(p, K.known(C, p))}</td><td>${dlt(K.cmpStarter(C, p))}</td><td><b>${wan(K.askOf(C, p))}</b></td>
        <td><button class="sm ${why ? '' : 'pri'}" data-act="talk" data-id="${p.id}" ${why ? `disabled title="${why}"` : ''}>${why ? '谈不了' : '谈判'}</button></td></tr>`; };
    return `${head}${fin}<div class="box"><h4>${trTab === 'short' ? '关注名单' : '球员市场'} <small>点一行看球员资料；「比首发」是和你同位置最弱的首发比</small></h4>${filt}
      <div class="tbw"><table class="tb mkt"><tr><th></th><th>球员</th><th>龄</th><th>能</th><th>潜力</th><th>比首发</th><th>要价</th><th></th></tr>${ps.map(row).join('') || '<tr><td colspan="8" class="dim">没有符合条件的球员</td></tr>'}</table></div>
      <p class="dim">自由球员只要签字费，过几轮没人要就会离开；挖别家主力要加价三成五。买人可以砍价，也可以拿自己的球员抵一部分钱；别家的替补还能租过来用到赛季末。</p></div>`;
  }
  function vSell() {
    const sq = K.squad(C, C.clubId).sort((a, b) => K.value(b) - K.value(a)), cur = C.season * 100 + C.round;
    const bids = C.bids.map((b) => { const p = C.players[b.pid]; return `<div class="bid ${b.unsol ? 'uns' : ''}"><span>${b.unsol ? '<s class="warn">主动来挖</s> ' : ''}<b>${info(b.from).name}</b> 为 <b>${esc(p.name)}</b>（${p.ovr}，身价 ${wan(K.value(p))}）报价 <u>${wan(b.amt)}</u><small>还剩 ${b.exp - C.round} 轮</small></span>
      <button class="pri" data-act="bidok" data-id="${b.id}">接受</button><button data-act="bidup" data-id="${b.id}" ${b.haggled ? 'disabled' : ''}>抬价 15%</button><button data-act="bidno" data-id="${b.id}">拒绝</button></div>`; }).join('');
    const acts = (p) => {
      if (p.loan) return `<span class="dim">从${info(p.loan.from).short}租来</span>`;
      if (p.lent) return `<span class="dim">外租在${info(p.lent).short}</span> <button class="sm" data-act="recall" data-id="${p.id}">召回</button>`;
      const lend = K.cantLend(C, p);
      return `<button class="sm" data-act="list" data-id="${p.id}">${p.listed ? '取消挂牌' : '挂牌'}</button>${p.listed ? `<button class="sm" data-act="shop" data-id="${p.id}" ${C.pushed[p.id] === cur ? 'disabled title="这一轮推销过了"' : ''}>推销</button>` : ''}${lend ? '' : `<button class="sm" data-act="lend" data-id="${p.id}" title="借给别的俱乐部踢比赛：成长更快、对方付一半工资、赛季结束回来">外租</button>`}`;
    };
    return `<div class="g2"><div><div class="box"><h4>收到的报价</h4>${bids || '<p class="dim">还没有报价。把球员挂牌，每一轮都可能有人来问价；想快点卖就点「推销」，马上会有俱乐部报价（价格偏低）。抬价有四成五的机会成功，否则对方撤回。</p>'}</div>
      <div class="box"><h4>租借</h4><ul class="tips"><li><b>租进</b>：在求购里点别家的替补，资料卡上有「租借」——付身价一成二的租借费，用到赛季末，最多同时租 ${K.MAX_LOAN} 个。</li><li><b>外租</b>：23 岁以下、不在首发里的年轻人可以借出去踢比赛，成长更快，对方付一半工资，赛季结束回来。</li></ul></div></div>
      <div class="box"><h4>我的球员 <small>${sq.length} / ${K.MAX_SQUAD} 人，不能少于 ${K.MIN_SQUAD} 人</small></h4><div class="tbw"><table class="tb"><tr><th>球员</th><th>龄</th><th>能</th><th>身价</th><th>周薪</th><th></th></tr>
      ${sq.map((p) => `<tr><td class="nm">${posTag(p)} ${esc(p.name)}${trait(p)}${status(p)}</td><td>${p.age}</td><td><b>${p.ovr}</b></td><td>${wan(K.value(p))}</td><td>${K.wage(p)}</td><td class="acts2">${acts(p)}</td></tr>`).join('')}</table></div></div></div>`;
  }
  function pinfoModal(pid) {
    const p = C.players[pid]; if (!p) return;
    const why = K.cantBuy(C, p), lw = K.cantLoan(C, p), kn = K.known(C, p), d = K.cmpStarter(C, p), star = C.short.includes(p.id), avg = K.avgRating(p);
    const verdict = d == null ? '' : d >= 3 ? `比你同位置最弱的首发强 <b class="pos2">${d}</b>，能直接进首发。` : d >= 0 ? `和你同位置最弱的首发差不多（${d >= 0 ? '+' : ''}${d}），算是补充轮换。` : `比你同位置最弱的首发弱 ${-d}，买来主要坐替补。`;
    modal(`<h3>球员资料</h3><div class="tk"><b>${esc(p.name)}</b>${posTag(p)}<span>${p.age} 岁 · ${p.club ? info(p.club).name + (K.isStarter(C, p) ? '主力' : '替补') : '自由球员'}</span>${trait(p)}</div>
      <div class="pcard"><div class="kv"><span>能力<b>${p.ovr}</b></span><span>潜力<b>${potText(p, kn)}</b></span><span>身价<b>${wan(K.value(p))}</b></span><span>要价<b>${wan(K.askOf(C, p))}</b></span><span>周薪<b>${wan(K.wage(p))}</b></span><span>本季<b>${p.apps} 场 ${p.g} 球</b></span><span>平均评分<b>${avg ? avg.toFixed(2) : '—'}</b></span><span>状态<b>${K.formOfP(p) ? K.formOfP(p).toFixed(1) : '—'}</b></span></div></div>
      ${LEG[p.name] ? `<p class="trt"><s class="leg">传奇</s>${LEG[p.name].blurb}。</p>` : ''}${p.trait ? `<p class="trt"><s class="tr">${TRAITS[p.trait].name}</s>${TRAITS[p.trait].tip}</p>` : ''}${p.alt ? `<p class="trt dim">还能踢${POS_NAME[p.alt]}。</p>` : ''}
      ${verdict ? `<p class="say sm">${verdict}</p>` : ''}${kn ? '' : `<p class="dim">潜力是球探的估计范围。做一份球探报告就能看清（${K.scoutFee(C) ? K.scoutFee(C) + ' 万' : '免费'}）。</p>`}
      <div class="acts"><button class="pri" data-act="talk" data-id="${p.id}" ${why ? `disabled title="${why}"` : ''}>${why ? why : '转会谈判'}</button>
        ${p.club ? `<button data-act="loan" data-id="${p.id}" ${lw ? `disabled title="${lw}"` : ''}>租借（${wan(K.loanFee(p))}）</button>` : ''}
        ${kn ? '' : `<button data-act="scout" data-id="${p.id}">球探报告（${K.scoutFee(C) ? K.scoutFee(C) + ' 万' : '免费'}）</button>`}
        <button data-act="short" data-id="${p.id}" data-m="1">${star ? '取消关注' : '★ 关注'}</button><button data-act="close">关闭</button></div>`, 'talkm');
  }
  function talkModal() {
    const t = C.talk, p = C.players[t.pid] || {}, cash = mine().money;
    const swaps = p.club && t.state === 'open' ? K.squad(C, C.clubId).filter((q) => K.swapOk(C, q) && K.swapValue(q) < t.ask).sort((a, b) => K.value(b) - K.value(a)) : [];
    const sp = t.swap && C.players[t.swap] && K.swapOk(C, C.players[t.swap]) ? C.players[t.swap] : null, sv = sp ? K.swapValue(sp) : 0;
    const quick = [0.7, 0.8, 0.9, 1].map((k) => { const tot = Math.round(t.ask * k / 10) * 10, v = Math.max(0, tot - sv); return `<button data-act="offer" data-v="${v}" ${v > cash ? 'disabled' : ''}>${k === 1 ? '照价' : `砍到 ${k * 10} 成`}<small>${wan(v)}${sp ? ' + 人' : ''}</small></button>`; }).join('');
    modal(`<h3>转会谈判</h3><div class="tk"><b>${esc(p.name || '')}</b>${p.pos ? posTag(p) : ''}<span>${p.age} 岁 · 能力 ${p.ovr} · 潜力 ${potText(p, t.state === 'deal' || K.known(C, p))}</span>${trait(p)}</div>
      <p class="say">${esc(t.msg)}</p>
      ${t.state === 'open' ? `<div class="pat">对方的耐心 ${[0, 1, 2].map((i) => `<i class="${i < t.pat ? 'on' : ''}"></i>`).join('')}<span>你的资金 ${wan(cash)}</span></div>
        ${swaps.length ? `<div class="swap"><span>加一名球员抵价</span><select id="swapP"><option value="">只出现金</option>${swaps.map((q) => `<option value="${q.id}" ${sp && sp.id === q.id ? 'selected' : ''}>${esc(q.name)}（${POS_NAME[q.pos]} ${q.ovr}，${q.age} 岁）抵 ${K.swapValue(q)} 万</option>`).join('')}</select></div>${sp ? `<p class="dim sm">对方按身价八折算 ${esc(sp.name)}：${wan(sv)}。下面的按钮只显示还要付的现金。</p>` : ''}` : ''}
        <div class="quick">${quick}</div><div class="own"><input id="offerAmt" type="number" step="10" min="0" value="${Math.max(0, Math.round(t.ask * 0.85 / 10) * 10 - sv)}"><span>万${sp ? ` + ${esc(sp.name)}` : ''}</span><button class="pri" data-act="offer" data-v="input">出价</button><button data-act="talkend">不谈了</button></div>`
      : `<div class="acts"><button class="pri" data-act="talkend">${t.state === 'deal' ? '欢迎加入' : '知道了'}</button></div>`}`, 'talkm');
  }

  // —— 俱乐部：设施 + 青训 ——
  function vClub() {
    const cl = mine(), up = K.facUpkeep(C);
    const fac = Object.keys(K.FAC).map((k) => { const F = K.FAC[k], l = K.facLv(C, k), cost = K.facCost(C, k);
      return `<div class="fac"><div class="fh"><b>${F.name}</b><span class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</span></div>
        <p class="fl">${F.lv[l - 1]}</p><p class="ft">${F.tip(l)}</p>${cost != null ? `<p class="fn dim">下一级：${F.tip(l + 1)}</p>` : '<p class="fn ok2">已经是最高级</p>'}
        <button class="${cost != null && cl.money >= cost ? 'pri' : ''}" data-act="fac" data-v="${k}" ${cost == null || cl.money < cost ? 'disabled' : ''}>${cost == null ? '满级' : `升级 · ${wan(cost)}`}</button></div>`; }).join('');
    const Y = C.youth;
    const yb = Y ? `<div class="box"><h4>青训新苗 <small>还能签 ${Y.left} 个 · 第 ${Y.until} 轮之前有效</small></h4><div class="ylist">${Y.list.map((c, i) => `<div class="yc ${c.signed ? 'done' : ''}"><div class="fh">${posTag(c)}<b>${esc(c.name)}</b><span>${c.age} 岁</span></div>
        <div class="kv"><span>能力<b>${c.ovr}</b></span><span>潜力<b>${c.pot}</b></span></div>${c.trait ? `<p>${trait(c)}</p>` : ''}<p class="dim">青训教练：${c.say}。</p>
        ${c.signed ? '<s class="ok">已签下</s>' : `<button class="${Y.left > 0 ? 'pri' : ''}" data-act="ysign" data-v="${i}" ${Y.left > 0 ? '' : 'disabled'}>签下</button>`}</div>`).join('')}</div>
        <p class="dim">潜力是他将来能长到的上限。年轻人上场比赛、训练选「带年轻人」、训练场升级、外租出去踢比赛，都能让他长得更快。</p></div>`
      : `<div class="box"><h4>青训新苗</h4><p class="dim">每个赛季开始时，青训营会推荐 ${K.FAC.youth.tip(K.facLv(C, 'youth')).match(/\d+/)[0]} 个孩子让你挑两个。青训营等级越高，人越多、起点越高。</p></div>`;
    return `<div class="finbar"><span>资金 <b class="${cl.money < 0 ? 'neg' : ''}">${wan(cl.money)}</b></span><span>设施维护 <b>${wan(up)}</b> / 轮</span><span>设施总等级 <b>${Object.keys(K.FAC).reduce((a, k) => a + K.facLv(C, k), 0)} / 25</b></span></div>
      ${yb}<div class="box"><h4>俱乐部设施 <small>花钱升级，马上见效；每高一级每轮多 4 万维护费</small></h4><div class="facs">${fac}</div></div>`;
  }

  // —— 联赛 ——
  function vLeague() {
    const tb = K.table(C);
    const table = `<table class="tb lg"><tr><th>#</th><th>球队</th><th>赛</th><th>胜</th><th>平</th><th>负</th><th>进</th><th>失</th><th>净</th><th>分</th><th>近况</th></tr>${tb.map((t) => `<tr class="${t.id === C.clubId ? 'me' : ''}"><td>${t.rank}</td><td><i class="crest s" style="background:${info(t.id).kit.shirt}"></i>${t.name}</td><td>${t.w + t.d + t.l}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}</td><td>${t.ga}</td><td>${t.gd > 0 ? '+' : ''}${t.gd}</td><td><b>${t.pts}</b></td><td>${last5(t)}</td></tr>`).join('')}</table>`;
    const fx = C.round < K.ROUNDS ? C.fixtures[C.round].map(([h, a]) => `<p class="${h === C.clubId || a === C.clubId ? 'me' : ''}">${info(h).name} <em>vs</em> ${info(a).name}</p>`).join('') : '<p class="dim">赛季结束</p>';
    const lastR = C.results.filter((x) => x.r === C.round - 1).map((x) => `<p class="${x.h === C.clubId || x.a === C.clubId ? 'me' : ''}">${info(x.h).name} <b>${x.score[0]} - ${x.score[1]}</b> ${info(x.a).name}</p>`).join('') || '<p class="dim">还没有比赛</p>';
    const sc = K.topScorers(C).map((p, i) => `<p class="${p.club === C.clubId ? 'me' : ''}">${i + 1}. ${esc(p.name)} <span class="dim">${info(p.club).short}</span><b>${p.g}</b></p>`).join('') || '<p class="dim">还没有进球</p>';
    const hist = C.history.map((h) => `<p>第 ${h.season} 赛季：执教${info(h.club).short}，第 ${h.rank} 名（冠军 ${h.champion}）</p>`).join('');
    return `<div class="g2 lgw"><div class="box"><h4>积分榜</h4>${table}</div><div><div class="box"><h4>第 ${Math.min(C.round + 1, K.ROUNDS)} 轮赛程</h4><div class="fx">${fx}</div><h4>上一轮</h4><div class="fx">${lastR}</div></div>
      <div class="box"><h4>射手榜</h4><div class="fx scr">${sc}</div></div>${hist ? `<div class="box"><h4>执教履历</h4><div class="fx">${hist}</div></div>` : ''}</div></div>`;
  }

  // —— 赛后 / 事件 / 赛季总结 ——
  function flow() {
    if (!C) return;
    if (C.report && !C.report.seen) return reportModal();
    if (C.phase === 'end') return seasonModal();
    if (C.event) return eventModal();
  }
  function reportModal() {
    const R = C.report, m = R.me, i = m.h === C.clubId ? 0 : 1, df = m.score[i] - m.score[1 - i];
    const gl = [0, 1].map((s) => m.goals.filter((g) => g.side === s).map((g) => `${esc(g.name)} ${g.min}'${g.ssr ? ` <em class="ssr">SSR「${g.ssr}」</em>` : g.kind ? ` <small class="dim">${KINDS[g.kind]}</small>` : ''}`).join('<br>') || '—');
    const kn = m.kinds ? m.kinds[i] : null, gimUsed = m.gims ? [...new Set(m.gims[i])].map((k) => GIM[k].name) : [], gimOpp = m.gims ? [...new Set(m.gims[1 - i])].map((k) => GIM[k].name) : [];
    const src = kn && Object.keys(kn).length ? `<h5>我方进攻来源 <small>射门 / 进球</small></h5><div class="srcs">${Object.entries(kn).sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).map(([k, v]) => `<span class="${v[1] ? 'hit' : ''}">${KINDS[k]}<b>${v[0]} / ${v[1]}</b></span>`).join('')}</div>` : '';
    const gm = gimUsed.length || gimOpp.length ? `<p class="dim gimr">${gimUsed.length ? `你用了奇招：${gimUsed.join('、')}。` : ''}${gimOpp.length ? `对方用了：${gimOpp.join('、')}。` : ''}</p>` : '';
    const net = R.fin.reduce((s, x) => s + x[1], 0);
    modal(`<h3>第 ${R.r + 1} 轮战报</h3><div class="big ${df > 0 ? 'w' : df < 0 ? 'l' : 'd'}"><span>${info(m.h).name}</span><b>${m.score[0]} - ${m.score[1]}</b><span>${info(m.a).name}</span></div>
      <div class="gl2"><div>${gl[0]}</div><div>${gl[1]}</div></div>${m.motm ? `<p class="motm">全场最佳　<b>${esc(m.motm.name)}</b> <span class="rt ${rtCls(m.motm.r)}">${m.motm.r.toFixed(1)}</span> <small class="dim">${info(m.motm.side ? m.a : m.h).short}</small></p>` : ''}
      ${m.rt ? `<h5>我方球员评分</h5><div class="rtg">${m.rt[i].map((x) => `<span class="${x.r >= 7.5 ? 'hi' : ''}"><i class="pos ${x.pos === 'WB' ? 'DF' : x.pos === 'AM' ? 'MF' : x.pos}"></i>${esc(x.name)}${x.g ? ` <small>⚽${x.g > 1 ? '×' + x.g : ''}</small>` : ''}${x.red ? ' <small class="neg">红牌</small>' : ''}<b class="rt ${rtCls(x.r)}">${x.r.toFixed(1)}</b></span>`).join('')}</div>` : ''}${src}${gm}
      <div class="g2 rep"><div><h5>其他场次</h5>${R.others.map((x) => `<p>${info(x.h).short} <b>${x.score[0]} - ${x.score[1]}</b> ${info(x.a).short}</p>`).join('')}
        <h5>联赛排名</h5><p class="rk">第 <b>${R.rankAfter}</b> 名${R.rankBefore && R.rankBefore !== R.rankAfter ? `（${R.rankBefore > R.rankAfter ? '↑' : '↓'} 上一轮第 ${R.rankBefore}）` : ''}</p></div>
        <div><h5>本轮收支 <b class="${net < 0 ? 'neg' : 'pos'}">${net > 0 ? '+' : ''}${wan(net)}</b></h5>${R.fin.map(([k, v]) => `<p>${k}<b class="${v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${v}</b></p>`).join('')}</div></div>
      ${R.notes.length ? `<h5>球队动态</h5><ul class="tips">${R.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <div class="acts"><button class="pri" data-act="repok">继续</button></div>`, 'repm');
  }
  function eventModal() {
    const v = K.eventView(C);
    modal(`<h3>本周 · ${v.title}</h3><p class="say">${esc(v.text)}</p><div class="choices">${v.choices.map((c, i) => `<button data-act="event" data-v="${i}"><b>${c.label}</b><small>${c.hint}</small></button>`).join('')}</div>`, 'evm');
  }
  function seasonModal() {
    const S = C.summary, v = { over: '超额完成目标！董事会追加了 300 万奖金。', ok: '完成了董事会的目标。', fail: '没有完成目标，董事会很不满。' }[S.verdict];
    modal(`<h3>第 ${S.season} 赛季结束</h3><div class="champ">冠军　<b>${S.champion}</b></div>
      <p class="say">你带领${info(C.clubId).name}拿到第 <b>${S.rank}</b> 名，赛季目标是「${K.goalText(S.goal)}」。${v}${S.sacked ? '<br><b class="neg">董事会信心见底，你被解雇了。</b>不过上赛季排名靠后的一家俱乐部愿意给你机会。' : ''}</p>
      <div class="g2 rep"><div><table class="tb mini">${S.table.map((t, i) => `<tr class="${t.id === C.clubId ? 'me' : ''}"><td>${i + 1}</td><td>${t.name}</td><td>${t.w}/${t.d}/${t.l}</td><td><b>${t.pts}</b></td></tr>`).join('')}</table></div>
      <div><h5>联赛奖金</h5><p>第 ${S.rank} 名 <b>+${wan(S.prize + S.bonus)}</b></p><h5>射手榜</h5>${S.scorers.map((x) => `<p class="${x.mine ? 'me' : ''}">${esc(x.name)} <span class="dim">${x.club}</span><b>${x.g}</b></p>`).join('')}</div></div>
      <div class="acts"><button class="pri" data-act="nextseason">${S.sacked ? '接受新工作' : '进入下一赛季'}</button></div>`, 'repm');
  }

  // —— 比赛日 ——
  function matchDay() {
    const iss = K.lineupIssues(C, C.clubId);
    if (iss.length) return modal(`<h3>阵容有问题</h3><p class="say">${iss.map((x) => `${slotName(mine().tac.form, x.n)}：${esc(x.why)}`).join('<br>')}</p><div class="acts"><button class="pri" data-act="fix">自动补位</button><button data-act="close">我自己调</button></div>`);
    const fx = K.nextFixture(C), ai0 = K.aiMarkOf(C, fx.opp, C.clubId);
    if (C.mark && !C.clubs[fx.opp].lineup.includes(C.mark)) C.mark = null;
    const mr = K.lineRatings(C, C.clubId, { marked: ai0, bonus: { mid: C.mark ? -K.MARK_COST : 0 } }), or = K.lineRatings(C, fx.opp, { marked: C.mark, bonus: { mid: ai0 ? -K.MARK_COST : 0 } });
    const byRow = (cid) => C.clubs[cid].lineup.map((pid, n) => [pid, n]).sort((a, b) => { const F = formOf(C.clubs[cid].tac.form).slots; return F[a[1]][2] - F[b[1]][2] || F[a[1]][3] - F[b[1]][3]; });
    const xi = (cid) => byRow(cid).map(([pid, n]) => { const p = C.players[pid]; return `<p><small>${slotName(C.clubs[cid].tac.form, n)}</small>${esc(p.name)}${C.clubs[cid].cap === pid ? '<i class="cap s">C</i>' : ''}${pid === C.mark || pid === ai0 ? `<s class="warn">被盯防 −${K.MARK_HIT}</s>` : ''}<b>${p.ovr}</b></p>`; }).join('');
    const edge = formEdge(mine().tac.form, C.clubs[fx.opp].tac.form), ai = ai0;
    const opps = C.clubs[fx.opp].lineup.map((id) => C.players[id]).filter((q) => q && q.pos !== 'GK').sort((a, b) => b.ovr - a.ovr).slice(0, 5);
    const markBox = `<div class="markb"><span>重点盯防</span><div class="seg">${[null, ...opps].map((q) => `<button data-act="mark" data-v="${q ? q.id : ''}" class="${(C.mark || null) === (q ? q.id : null) ? 'on' : ''}">${q ? `${esc(q.name)} <small>${q.ovr}</small>` : '不盯人'}</button>`).join('')}</div>
      <p class="dim">派一个人全场贴身看住对方核心：他的能力 −${K.MARK_HIT}，但你的中场少一个帮手（中场 −${K.MARK_COST}）。</p>${ai ? `<p class="warn2">情报：${info(fx.opp).short}准备派人盯死你的 <b>${esc(C.players[ai].name)}</b>（他这场能力 −${K.MARK_HIT}）。可以考虑换个打法，或者让别人多承担进攻。</p>` : ''}</div>`;
    modal(`<h3>比赛日 · 第 ${C.round + 1} 轮</h3><div class="big"><span>${info(fx.h).name}</span><b>VS</b><span>${info(fx.a).name}</span></div>
      ${edge.notes.length ? `<p class="edge">阵型对位：${edge.notes.join('；')}</p>` : ''}${markBox}
      <div class="g2 pre"><div><h5>${info(C.clubId).short} · ${formOf(mine().tac.form).name} ${tacTags(mine().tac)}</h5>${ratingsHtml(mr)}<div class="xi">${xi(C.clubId)}</div></div><div><h5>${info(fx.opp).short} · ${formOf(C.clubs[fx.opp].tac.form).name} ${tacTags(C.clubs[fx.opp].tac)}</h5>${ratingsHtml(or)}<div class="xi">${xi(fx.opp)}</div></div></div>
      <div class="acts"><button class="pri" data-act="kick" data-v="1">进场指挥</button><button data-act="kick" data-v="0">交给助教（直接出结果）</button><button data-act="close">再调整一下</button></div>`, 'prem');
  }
  function simRound(list, onOne) {
    const snap = JSON.parse(JSON.stringify(C));
    return new Promise((resolve) => {
      const out = new Array(list.length); let w = null, settled = false;
      const finish = () => { if (settled) return; settled = true; if (w) w.terminate(); resolve(out); };
      const fallback = () => { if (settled) return; list.forEach((m, i) => { if (!out[i]) { out[i] = runToEnd(createMatchDay(snap, m.h, m.a, { seed: m.seed, auto: true, style: STYLE })); if (onOne) onOne(i, out[i]); } }); finish(); };
      if (!list.length) return finish();
      try {
        w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (ev) => { const d = ev.data; if (d.err) return fallback(); out[d.i] = d.res; if (onOne) onOne(d.i, d.res); if (d.done) finish(); };
        w.onerror = () => fallback();
        w.postMessage({ C: snap, list, style: STYLE });
      } catch (e) { fallback(); }
    });
  }
  function kick(watch) {
    const all = roundList(C, 'all');
    if (watch) {
      const m = all.find((x) => x.mine);
      pending = simRound(all.filter((x) => !x.mine));
      md = createMatchDay(C, m.h, m.a, { seed: m.seed, style: STYLE });
      me = md.sides.findIndex((s) => s.cid === C.clubId); outSel = null; sig = '';
      closeModal(); office.classList.add('hidden');
      api.play(md, onFull);
      coachBuild();
    } else {
      modal(`<h3>第 ${C.round + 1} 轮 · 各球场比赛进行中</h3><div class="live">${all.map((m, i) => `<p id="lv${i}" class="${m.mine ? 'me' : ''}">${info(m.h).name} <b>…</b> ${info(m.a).name}</p>`).join('')}</div><p class="dim">助理教练按你定的战术代为指挥。</p>`, 'livem');
      simRound(all, (i, r) => { const e = $('#lv' + i); if (e) e.querySelector('b').textContent = `${r.score[0]} - ${r.score[1]}`; }).then((res) => setTimeout(() => finishRound(res), 600));
    }
  }
  function onFull(res) {
    office.classList.remove('hidden');
    modal('<h3>终场哨响</h3><p class="say">正在等其他球场的比赛结束……</p>');
    pending.then((others) => finishRound([res, ...others]));
  }
  function finishRound(all) {
    for (const r of all) K.applyMatch(C, r);
    K.endRound(C);
    md = null; pending = null; tab = 'home'; sel = null;
    closeModal(); office.classList.remove('hidden');
    render(); flow();
  }

  // —— 教练席（比赛中右侧面板） ——
  function coachBuild() {
    if (!md) return;
    const s = md.sides[me], on = onPitch(md, me);
    sig = on.map((f) => f.pid).join(',') + '|' + s.bench.join(',') + '|' + outSel + '|' + liveSig();
    const fm = s.tac.form;
    const order = { GK: 0, DF: 1, MF: 2, FW: 3 };
    const rows = on.slice().sort((a, b) => order[a.role] - order[b.role] || a.n - b.n).map((f) => { const p = C.players[f.pid], sc = f.role === 'GK' ? 'GK' : slotCls(fm, f.n), pc = sc === 'WB' ? 'DF' : sc === 'AM' ? 'MF' : sc; return `<button class="cr ${outSel === f.pid ? 'on' : ''}" data-out="${f.pid}"><i class="pos ${pc}" title="${slotName(fm, f.n)}">${slotName(fm, f.n).slice(0, 2)}</i><span>${esc(p.name)}${trait(p)}</span><b>${p.ovr}</b>${bar(s.stam[f.pid], f.pid)}</button>`; }).join('');
    const bench = outSel ? `<h5>换谁上？<small>点替补完成换人</small></h5>${s.bench.map((pid) => { const p = C.players[pid]; return `<button class="cr in" data-in="${pid}"><i class="pos ${p.pos}">${POS_NAME[p.pos]}</i><span>${esc(p.name)}${trait(p)}</span><b>${p.ovr}</b>${bar(p.fit)}</button>`; }).join('') || '<p class="dim">替补席没人了。</p>'}` : '';
    $('#tab-coach').innerHTML = `<div class="cz"><h5>球队实时评分 <small>体能下降会拉低</small></h5><div class="rts sm">${[['att', '攻'], ['mid', '中'], ['def', '防'], ['gk', '门']].map(([k, n]) => `<span>${n}<b data-rt="${k}">${Math.round(s.raw[k])}</b></span>`).join('')}</div></div>
      <div class="cz"><h5>阵型 <small>${formOf(s.tac.form).name}</small></h5><div class="fg">${FORM_KEYS.map((k) => `<button data-ct="form" data-v="${k}" class="${s.tac.form === k ? 'on' : ''}" title="${FORMS[k].tip}">${FORMS[k].name}</button>`).join('')}</div></div>
      ${['men', 'pas', 'prs', 'foc'].map((k) => `<div class="cz"><h5>${TAC[k].name}</h5><div class="seg sm">${SHORT[k].map((n, i) => `<button data-ct="${k}" data-v="${i}" class="${s.tac[k] === i ? 'on' : ''}" title="${TAC[k].opts[i][1]}">${n}</button>`).join('')}</div></div>`).join('')}
      ${gimHtml(s)}
      ${srcHtml()}
      <div class="cz"><h5>换人 <small>还剩 ${s.subs} 次 · 先点要换下的人</small></h5>${rows}${bench}</div>`;
  }
  function gimHtml(s) {
    const ban = banned(md, me);
    return `<div class="cz gims"><h5>奇招 <small>${ban ? '<span class="neg">你被赶上看台了，暂时不能指挥</span>' : '开关类可以随时关掉；一次性的每场一次'}</small></h5><div class="gg">${Object.entries(GIM).map(([k, g]) => { const on = s.gim[k], used = g.type === 'once' && s.used[k]; return `<button data-gim="${k}" class="${on ? 'on' : ''}${used ? ' used' : ''}" ${used || ban ? 'disabled' : ''} title="${g.tip}">${g.name}${g.type === 'once' ? '<small>一次</small>' : on ? '<small>进行中</small>' : ''}</button>`; }).join('')}</div></div>`;
  }
  function srcHtml() {
    const kn = md.M.stats[me].kinds, e = Object.entries(kn);
    return `<div class="cz"><h5>本场进攻来源 <small>射门 / 进球</small></h5>${e.length ? `<div class="srcs sm">${e.sort((a, b) => b[1][0] - a[1][0]).map(([k, v]) => `<span class="${v[1] ? 'hit' : ''}">${KINDS[k]}<b>${v[0]}/${v[1]}</b></span>`).join('')}</div>` : '<p class="dim">还没有射门。</p>'}</div>`;
  }
  const liveSig = () => { const s = md.sides[me]; return JSON.stringify([s.gim, s.used, banned(md, me), md.M.stats[me].kinds, s.tac]); };
  function coachUpdate() {
    if (!md) return;
    const s = md.sides[me], on = onPitch(md, me);
    if (on.map((f) => f.pid).join(',') + '|' + s.bench.join(',') + '|' + outSel + '|' + liveSig() !== sig) return coachBuild();
    const box = $('#tab-coach');
    box.querySelectorAll('[data-st]').forEach((u) => { const v = s.stam[u.dataset.st]; if (v == null) return; u.style.width = Math.round(v) + '%'; u.className = v < 55 ? 'lo' : v < 72 ? 'mid' : ''; });
    box.querySelectorAll('[data-rt]').forEach((b) => { b.textContent = Math.round(s.raw[b.dataset.rt]); });
  }
  $('#tab-coach').addEventListener('click', (ev) => {
    if (!md) return;
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.gim) { const err = useGim(md, me, b.dataset.gim); if (err) toast(err); coachBuild(); }
    else if (b.dataset.ct) { const k = b.dataset.ct, err = setTac(md, me, k, k === 'form' ? b.dataset.v : +b.dataset.v); if (err) toast(err); coachBuild(); }
    else if (b.dataset.out) { outSel = outSel === b.dataset.out ? null : b.dataset.out; if (md.sides[me].subs <= 0) { outSel = null; toast('换人名额用完了。'); } coachBuild(); }
    else if (b.dataset.in && outSel) { const err = sub(md, me, outSel, b.dataset.in); if (err) toast(err); outSel = null; coachBuild(); }
  });

  // —— 点击分发 ——
  function act(a, d, el) {
    switch (a) {
      case 'exit': return exitOffice();
      case 'tab': tab = d.tab; sel = null; return render();
      case 'matchday': return matchDay();
      case 'season': return seasonModal();
      case 'close': return closeModal();
      case 'fix': K.fixLineup(C, C.clubId); closeModal(); render(); return matchDay();
      case 'kick': return kick(d.v === '1');
      case 'train': C.train = d.v; return render();
      case 'pick': pick(d.id); return render();
      case 'slot': putSlot(+d.n); return render();
      case 'unsel': sel = null; return render();
      case 'sqsort': sqSort = d.v; return render();
      case 'form': { if (mine().tac.form === d.v) return; mine().tac.form = d.v; K.refit(C, C.clubId); sel = null; toast(`改打 ${FORMS[d.v].name}，首发按新阵型重新站好了位置。`); return render(); }
      case 'captain': { const cl = mine(); cl.cap = d.id; cl.capFix = true; toast(`${C.players[d.id].name} 戴上了队长袖标。`); return render(); }
      case 'auto': K.autoLineup(C, C.clubId); sel = null; toast('已按当前阵型选出最强首发。'); return render();
      case 'list': { const p = C.players[d.id]; K.setListed(C, d.id, !p.listed); toast(p.listed ? `${p.name} 已挂牌，等其他俱乐部报价。` : `${p.name} 已取消挂牌。`); return render(); }
      case 'release': { const p = C.players[d.id]; return modal(`<h3>解约</h3><p class="say">和 ${esc(p.name)} 解约要付 ${wan(K.wage(p) * 2)} 补偿，他会成为自由球员。确定吗？</p><div class="acts"><button class="pri" data-act="release2" data-id="${p.id}">解约</button><button data-act="close">算了</button></div>`); }
      case 'release2': toast(K.release(C, d.id)); sel = null; closeModal(); return render();
      case 'tac': mine().tac[d.k] = +d.v; return render();
      case 'trtab': trTab = d.v; return render();
      case 'mk': mk[d.k] = d.v; return render();
      case 'afford': mk.afford = !mk.afford; return render();
      case 'pinfo': return pinfoModal(d.id);
      case 'gotab': tab = d.v; return render();
      case 'fac': toast(K.upgradeFac(C, d.v)); return render();
      case 'ysign': toast(K.signYouth(C, +d.v)); return render();
      case 'mark': K.setMark(C, d.v || null); return matchDay();
      case 'short': { const on = K.toggleShort(C, d.id); toast(on ? `已关注 ${C.players[d.id].name}。` : '已取消关注。'); render(); if (d.m) pinfoModal(d.id); return; }
      case 'scout': { toast(K.scoutPlayer(C, d.id)); render(); return pinfoModal(d.id); }
      case 'loan': { toast(K.loanIn(C, d.id)); closeModal(); return render(); }
      case 'lend': { toast(K.lendOut(C, d.id)); return render(); }
      case 'recall': { toast(K.recall(C, d.id)); return render(); }
      case 'shop': { toast(K.shopAround(C, d.id)); return render(); }
      case 'talk': K.startTalk(C, d.id); return talkModal();
      case 'offer': { const v = d.v === 'input' ? +$('#offerAmt').value : +d.v; if (!(v >= 0) || (v === 0 && !C.talk.swap)) return toast('先填一个出价。'); K.offer(C, v, C.talk.swap || null); render(); return talkModal(); }
      case 'talkend': C.talk = null; closeModal(); return render();
      case 'bidok': toast(K.acceptBid(C, +d.id)); return render();
      case 'bidup': toast(K.counterBid(C, +d.id)); return render();
      case 'bidno': K.rejectBid(C, +d.id); return render();
      case 'repok': C.report.seen = true; closeModal(); save(); return flow();
      case 'event': { const msg = K.resolveEvent(C, +d.v); render(); return modal(`<h3>结果</h3><p class="say">${esc(msg)}</p><div class="acts"><button class="pri" data-act="close">好的</button></div>`); }
      case 'nextseason': { const ch = K.nextSeason(C); tab = 'home'; render(); return modal(`<h3>第 ${C.season} 赛季</h3><p class="say">新赛季的目标：${K.goalText(C.board.goal)}。</p><ul class="tips">${ch.map((x) => `<li>${esc(x)}</li>`).join('') || '<li>休赛期风平浪静。</li>'}</ul><div class="acts"><button class="pri" data-act="close">开始</button></div>`, 'repm'); }
    }
  }
  for (const box of [office, modalBox]) box.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-act]'); if (!t || t.disabled) return;
    ev.stopPropagation();
    act(t.dataset.act, t.dataset, t);
  });
  modalBox.addEventListener('change', (ev) => { if (ev.target.id === 'swapP' && C && C.talk) { C.talk.swap = ev.target.value || null; talkModal(); } });
  $('#oNav').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) { tab = b.dataset.tab; sel = null; render(); } });

  // —— 标题画面 ——
  $('#bCareer').addEventListener('click', () => { const s = load(); if (s) { C = s; openOffice(); } else pickScreen(); });
  $('#bNew').addEventListener('click', pickScreen);
  $('#bFriendly').addEventListener('click', () => showPanel('mFriendly'));
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => showPanel('mHome')));
  $('#pickClubs').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    C = K.newCareer(b.dataset.club, +b.dataset.seed);
    openOffice();
    modal(`<h3>欢迎上任</h3><p class="say">你现在是${info(C.clubId).name}的主教练兼经理。<br>董事会的赛季目标：<b>${K.goalText(C.board.goal)}</b>。</p>
      <ul class="tips"><li><b>阵容</b>：7 种阵型任选，点两名球员就能互换；注意体能和状态。</li><li><b>战术</b>：心态、传球、逼抢、进攻重点，各有利弊，看对手的打法来定。</li><li><b>转会</b>：买人可以砍价，卖人可以抬价。</li><li><b>比赛日</b>：进场后在右侧「指挥」面板随时改战术、换人；中场还能训话。</li></ul>
      <div class="acts"><button class="pri" data-act="close">开始工作</button></div>`, 'repm');
  });
  homeHint();

  return {
    coachUpdate, coachBuild,
    halfHtml: () => '<div class="talk"><p>中场训话——你要对球员们说什么？</p><div><button data-talk="praise"><b>表扬</b><small>领先时最管用</small></button><button data-talk="calm"><b>冷静布置</b><small>稳妥，回一点体能</small></button><button data-talk="rage"><b>怒吼</b><small>落后时可能骂醒，也可能骂懵</small></button></div></div>',
    talk: (kind) => { const m = teamTalk(md, me, kind); coachBuild(); return m; },
    get C() { return C; }, set C(v) { C = v; }, get md() { return md; }, get side() { return me; },
    act, render, openOffice, save,
  };
}

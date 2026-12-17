// 球员关节模型、足球、阴影、拖尾；把一帧模拟数据应用到模型上
import * as THREE from '../../lib/three.module.js';
import { S, BR } from '../sim/util.js';
import { NFIG, PF, F_BALL } from '../sim/engine.js';

const SKIN = [0xf0c8a4, 0xd9a47a, 0xa8754d, 0x6e4a30, 0xf5d6bb];
const HAIR = [0x1b1612, 0x3a2716, 0x6b4a22, 0xc9a352, 0x111111, 0x8a3b1e];
const BOOT = [0x111111, 0xf5f5f5, 0xff5a1f, 0x19d3c5, 0xe7ff3a];

const G = {
  torso: new THREE.CapsuleGeometry(0.17, 0.27, 4, 10),
  shorts: new THREE.CylinderGeometry(0.185, 0.2, 0.24, 10),
  head: new THREE.SphereGeometry(0.118, 14, 12),
  hair: new THREE.SphereGeometry(0.126, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
  neck: new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8),
  upper: new THREE.CapsuleGeometry(0.052, 0.2, 3, 8),
  fore: new THREE.CapsuleGeometry(0.044, 0.2, 3, 8),
  hand: new THREE.SphereGeometry(0.052, 8, 6),
  thigh: new THREE.CapsuleGeometry(0.078, 0.28, 3, 8),
  sleg: new THREE.CylinderGeometry(0.098, 0.105, 0.2, 8),
  shin: new THREE.CapsuleGeometry(0.06, 0.3, 3, 8),
  boot: new THREE.BoxGeometry(0.1, 0.075, 0.26),
};
const lam = (c) => new THREE.MeshLambertMaterial({ color: c });

function numberTexture(num, fg) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = fg; g.font = 'bold 50px Bahnschrift, "DIN Alternate", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 32, 35);
  return new THREE.CanvasTexture(c);
}
function lum(hex) { const c = new THREE.Color(hex); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; }

function buildFigure(kit, seed, num, isGk) {
  const rnd = (n) => (Math.abs(Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1);
  const mShirt = lam(kit.shirt), mShorts = lam(kit.shorts), mSocks = lam(kit.socks);
  const mSkin = lam(SKIN[(rnd(1) * SKIN.length) | 0]), mHair = lam(HAIR[(rnd(2) * HAIR.length) | 0]), mBoot = lam(BOOT[(rnd(3) * BOOT.length) | 0]);
  const root = new THREE.Group(); root.scale.setScalar(S * (0.96 + rnd(4) * 0.08));
  const body = new THREE.Group(); body.rotation.order = 'YXZ'; root.add(body);
  const add = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  const torso = add(body, G.torso, mShirt, 0, 0.31, 0); torso.scale.set(1.15, 1, 0.72);
  const sh = add(body, G.shorts, mShorts, 0, -0.03, 0); sh.scale.set(1, 1, 0.75);
  add(body, G.neck, mSkin, 0, 0.6, 0);
  const head = new THREE.Group(); head.position.set(0, 0.62, 0); body.add(head);
  add(head, G.head, mSkin, 0, 0.1, 0);
  const hair = add(head, G.hair, mHair, 0, 0.105, -0.008); hair.rotation.x = -0.28;
  if (num) {
    const nm = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ map: numberTexture(num, lum(kit.shirt) > 0.55 ? '#14161c' : '#ffffff'), transparent: true, depthWrite: false }));
    nm.position.set(0, 0.36, -0.128); nm.rotation.y = Math.PI; body.add(nm);
  }
  const limb = (sx) => {
    const shd = new THREE.Group(); shd.position.set(sx * 0.235, 0.52, 0); body.add(shd);
    add(shd, G.upper, isGk ? mShirt : mShirt, 0, -0.15, 0);
    const el = new THREE.Group(); el.position.set(0, -0.29, 0); shd.add(el);
    add(el, G.fore, isGk ? mShirt : mSkin, 0, -0.13, 0);
    const hand = add(el, G.hand, isGk ? lam(0xf2f2f2) : mSkin, 0, -0.28, 0); if (isGk) hand.scale.setScalar(1.5);
    const hip = new THREE.Group(); hip.position.set(sx * 0.1, 0, 0); body.add(hip);
    add(hip, G.thigh, mSkin, 0, -0.22, 0);
    add(hip, G.sleg, mShorts, 0, -0.12, 0);
    const kn = new THREE.Group(); kn.position.set(0, -0.45, 0); hip.add(kn);
    add(kn, G.shin, mSocks, 0, -0.2, 0);
    add(kn, G.boot, mBoot, 0, -0.432, 0.06);
    return { shd, el, hip, kn };
  };
  const L = limb(1), R = limb(-1);
  return { root, body, head, L, R };
}

function shadowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  // 四盏灯塔 → 十字形的四道淡影，这是夜场足球的标志性观感
  for (let i = 0; i < 4; i++) {
    g.save(); g.translate(64, 64); g.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    const lg = g.createLinearGradient(0, 0, 58, 0);
    lg.addColorStop(0, 'rgba(0,0,0,0.42)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lg; g.beginPath(); g.ellipse(26, 0, 30, 7, 0, 0, Math.PI * 2); g.fill(); g.restore();
  }
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 16);
  rg.addColorStop(0, 'rgba(0,0,0,0.5)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
function ballTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#15171c';
  const spots = [[16, 16], [48, 10], [80, 18], [112, 12], [0, 40], [32, 44], [64, 40], [96, 46], [128, 40], [20, 62], [70, 62], [110, 2]];
  for (const [x, y] of spots) { g.beginPath(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 - 1.57; g.lineTo(x + Math.cos(a) * 8, y + Math.sin(a) * 6.5); } g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function buildFigures(scene, kits, teams) {
  const figs = [];
  const sTex = shadowTexture();
  const sGeo = new THREE.PlaneGeometry(1, 1); sGeo.rotateX(-Math.PI / 2);
  const sMat = new THREE.MeshBasicMaterial({ map: sTex, transparent: true, depthWrite: false });
  const gkKit = [{ shirt: '#c6f032', shorts: '#1c1f26', socks: '#c6f032' }, { shirt: '#ff5fa2', shorts: '#1c1f26', socks: '#ff5fa2' }];
  for (let i = 0; i < NFIG; i++) {
    let kit, num = 0, isGk = false;
    if (i === 22) kit = { shirt: '#19c3d6', shorts: '#16181d', socks: '#16181d' };
    else { const t = i < 11 ? 0 : 1, n = i % 11; isGk = n === 0; kit = isGk ? gkKit[t] : kits[t]; num = teams[t].players[n].num; }
    const f = buildFigure(kit, i * 7 + 3, num, isGk);
    scene.add(f.root);
    f.shadow = new THREE.Mesh(sGeo, sMat); f.shadow.renderOrder = 1; scene.add(f.shadow);
    figs.push(f);
  }
  // 裁判手里的牌：平时收着，出牌时举过头顶
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.17, 0.012), new THREE.MeshBasicMaterial({ color: 0xffd60a, fog: false }));
  card.position.set(0, -0.4, 0.01); card.visible = false; figs[22].R.el.add(card);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BR, 18, 14), new THREE.MeshLambertMaterial({ map: ballTexture() }));
  scene.add(ball);
  ball.scale.setScalar(1.15);
  const hc = document.createElement('canvas'); hc.width = hc.height = 64;
  { const g = hc.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(0.35, 'rgba(255,255,240,0.28)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 64, 64); }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  scene.add(halo);
  const bSh = new THREE.Mesh(new THREE.CircleGeometry(BR * 1.25, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }));
  bSh.renderOrder = 1; scene.add(bSh);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }));
  ring.renderOrder = 2; scene.add(ring);
  // 重炮拖尾
  const TR = 16, trail = [];
  const tGeo = new THREE.SphereGeometry(BR * 0.95, 8, 6);
  for (let i = 0; i < TR; i++) {
    const m = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.visible = false; scene.add(m); trail.push(m);
  }
  const hist = []; let heat = 0;
  const qx = new THREE.Quaternion(), ax = new THREE.Vector3();
  const ringCols = [new THREE.Color(kits[0].shirt), new THREE.Color(kits[1].shirt)];

  return {
    apply(f, dt) {
      for (let i = 0; i < NFIG; i++) {
        const o = i * PF, g = figs[i];
        const on = f[o + 3] > -0.5;                 // 被罚下的人不再出现在场上
        g.root.visible = g.shadow.visible = on;
        if (!on) continue;
        g.root.position.set(f[o], 0, f[o + 1]); g.root.rotation.y = f[o + 2];
        const p = o + 4;
        g.body.position.y = 0.92 + f[p]; g.body.rotation.x = f[p + 1]; g.body.rotation.z = f[p + 2]; g.body.rotation.y = f[p + 3];
        g.L.hip.rotation.x = -f[p + 4]; g.R.hip.rotation.x = -f[p + 5]; g.L.hip.rotation.z = f[p + 6]; g.R.hip.rotation.z = -f[p + 7];
        g.L.kn.rotation.x = f[p + 8]; g.R.kn.rotation.x = f[p + 9];
        g.L.shd.rotation.x = -f[p + 10]; g.R.shd.rotation.x = -f[p + 11]; g.L.shd.rotation.z = f[p + 12]; g.R.shd.rotation.z = -f[p + 13];
        g.L.el.rotation.x = -f[p + 14]; g.R.el.rotation.x = -f[p + 15];
        g.head.rotation.x = f[p + 16];
        const sc = 3.4 * (1 - Math.min(0.4, Math.max(0, f[p]) * 0.5));
        g.shadow.position.set(f[o], 0.03, f[o + 1]); g.shadow.scale.set(sc, 1, sc);
      }
      const b = F_BALL, bx = f[b], by = f[b + 1], bz = f[b + 2];
      const cd = Math.round(f[b + 13]);
      card.visible = cd > 0;
      if (cd > 0) card.material.color.setHex(cd === 2 ? 0xe5252a : 0xffd60a);
      ball.position.set(bx, by, bz);
      ax.set(Math.cos(f[b + 4]), 0, -Math.sin(f[b + 4])); qx.setFromAxisAngle(ax, f[b + 3]); ball.quaternion.copy(qx);
      const hk = Math.min(1, Math.max(0, (by - 1.2) / 5));       // 高空球加一圈光晕，免得在看台背景里看不见
      halo.position.set(bx, by, bz); halo.scale.setScalar(0.5 + hk * 1.5); halo.material.opacity = 0.25 + hk * 0.6;
      const hs = 1 + Math.min(2.2, by * 0.16);
      bSh.position.set(bx, 0.035, bz); bSh.scale.set(hs, 1, hs); bSh.material.opacity = 0.42 / hs;
      const own = f[b + 5];
      if (own >= 0 && own < 22) {
        const o = Math.round(own) * PF;
        ring.visible = true; ring.position.set(f[o], 0.04, f[o + 1]); ring.material.color.copy(ringCols[own < 11 ? 0 : 1]).lerp(new THREE.Color(0xffffff), 0.45);
      } else ring.visible = false;
      // 拖尾
      heat += ((f[b + 6] > 0.5 ? 1 : 0) - heat) * Math.min(1, dt * 9);
      hist.unshift([bx, by, bz]); if (hist.length > TR * 2) hist.pop();
      for (let i = 0; i < TR; i++) {
        const h = hist[(i + 1) * 2 - 1], m = trail[i];
        if (!h || heat < 0.03) { m.visible = false; continue; }
        m.visible = true; m.position.set(h[0], h[1], h[2]);
        const k = 1 - i / TR; m.scale.setScalar(0.35 + k * 0.6); m.material.opacity = heat * k * 0.34;
      }
    },
    resetTrail() { hist.length = 0; heat = 0; },
  };
}

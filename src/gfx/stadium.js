// 夜场球场：草皮、球门球网、看台人群、广告牌、灯塔
import * as THREE from '../../lib/three.module.js';
import { PT } from '../sim/util.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function pitchTexture() {
  const W = 2048, MW = 113, MH = 76, H = Math.round((W * MH) / MW), k = W / MW;
  const c = canvas(W, H), g = c.getContext('2d');
  const X = (x) => (x + MW / 2) * k, Z = (z) => (z + MH / 2) * k;
  g.fillStyle = '#2a7a36'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 20; i++) {       // 割草条纹
    g.fillStyle = i % 2 ? '#2f8a3d' : '#277534';
    g.fillRect(X(-52.5 + i * 5.25), 0, 5.25 * k + 1, H);
  }
  // 细碎噪点，避免草皮太"塑料"
  for (let i = 0; i < 26000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    g.fillRect(Math.random() * W, Math.random() * H, 2, 3);
  }
  const rg = g.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.62);
  rg.addColorStop(0, 'rgba(255,255,220,0.07)'); rg.addColorStop(1, 'rgba(0,10,0,0.3)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.92)'; g.fillStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 0.15 * k;
  const rect = (x0, z0, x1, z1) => g.strokeRect(X(x0), Z(z0), (x1 - x0) * k, (z1 - z0) * k);
  rect(-52.5, -34, 52.5, 34);
  g.beginPath(); g.moveTo(X(0), Z(-34)); g.lineTo(X(0), Z(34)); g.stroke();
  g.beginPath(); g.arc(X(0), Z(0), 9.15 * k, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(X(0), Z(0), 0.25 * k, 0, Math.PI * 2); g.fill();
  for (const s of [-1, 1]) {
    const gx = s * 52.5;
    rect(Math.min(gx, gx - s * 16.5), -20.16, Math.max(gx, gx - s * 16.5), 20.16);
    rect(Math.min(gx, gx - s * 5.5), -9.16, Math.max(gx, gx - s * 5.5), 9.16);
    g.beginPath(); g.arc(X(gx - s * 11), Z(0), 0.22 * k, 0, Math.PI * 2); g.fill();
    const a = Math.acos(5.5 / 9.15);
    g.beginPath();
    if (s > 0) g.arc(X(gx - 11), Z(0), 9.15 * k, Math.PI - a, Math.PI + a); else g.arc(X(gx + 11), Z(0), 9.15 * k, -a, a);
    g.stroke();
    for (const t of [-1, 1]) {
      g.beginPath();
      const cx = X(gx), cz = Z(t * 34);
      const a0 = s > 0 ? (t > 0 ? Math.PI : Math.PI / 2) : (t > 0 ? -Math.PI / 2 : 0);
      g.arc(cx, cz, 1 * k, a0, a0 + Math.PI / 2); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { tex, MW, MH };
}

function crowdTexture(cols, weights) {
  const c = canvas(512, 256), g = c.getContext('2d');
  g.fillStyle = '#0d1018'; g.fillRect(0, 0, 512, 256);
  const neutral = ['#d9d2c5', '#8a8f9c', '#3b4252', '#c2a27e', '#f0e6d8', '#5b6474', '#2c313c', '#a9684c'];
  for (let r = 0; r < 32; r++) {
    for (let x = 0; x < 128; x++) {
      if (Math.random() < 0.05) continue;
      const q = Math.random();
      let col;
      if (q < weights[0]) col = cols[0]; else if (q < weights[0] + weights[1]) col = cols[1]; else col = neutral[(Math.random() * neutral.length) | 0];
      const ox = x * 4 + (r % 2), oy = r * 8;
      g.fillStyle = col; g.fillRect(ox, oy + 3, 3, 5);
      g.fillStyle = ['#e7c3a4', '#c99673', '#8b5e3c', '#f1d2b8'][(Math.random() * 4) | 0]; g.fillRect(ox + 0.5, oy + 0.5, 2, 2.5);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
  return tex;
}

function adTexture() {
  const c = canvas(2048, 48), g = c.getContext('2d');
  const items = [['星环航空', '#0b2a6b', '#ffffff'], ['KITE 运动', '#c8ff3d', '#10141c'], ['云杉银行', '#0e4d3a', '#eafff4'], ['拾光相机', '#f4f1ea', '#b3261e'],
    ['潮汐能源', '#0a1a2c', '#57d4ff'], ['北岸苏打', '#ff6b2c', '#fff6ea'], ['FM · 观赛模式', '#141821', '#ffd15a'], ['远山轮胎', '#e8e8e8', '#1b1b1b']];
  const w = 2048 / items.length;
  items.forEach(([t, bg, fg], i) => {
    g.fillStyle = bg; g.fillRect(i * w, 0, w, 48);
    g.fillStyle = fg; g.font = 'bold 30px "Microsoft YaHei UI","PingFang SC",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t, i * w + w / 2, 25);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 4;
  return tex;
}

function glowTexture() {
  const c = canvas(128, 128), g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.15, 'rgba(235,245,255,0.75)'); rg.addColorStop(0.45, 'rgba(170,200,255,0.18)'); rg.addColorStop(1, 'rgba(120,160,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// 斜面看台（四边形）
function standQuad(p0, p1, p2, p3, tex, rx, ry) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...p0, ...p1, ...p2, ...p3], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, rx, 0, rx, ry, 0, ry], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
}

function buildGoal(scene, s) {
  const gx = s * PT.hx, D = PT.netD, mat = new THREE.MeshBasicMaterial({ color: 0xf4f6f8 });
  const post = new THREE.CylinderGeometry(0.07, 0.07, PT.gh, 10);
  for (const z of [-PT.gz, PT.gz]) { const m = new THREE.Mesh(post, mat); m.position.set(gx, PT.gh / 2, z); scene.add(m); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, PT.gz * 2 + 0.14, 10), mat);
  bar.rotation.x = Math.PI / 2; bar.position.set(gx, PT.gh, 0); scene.add(bar);
  const sup = new THREE.MeshBasicMaterial({ color: 0x9aa3ad });
  for (const z of [-PT.gz, PT.gz]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, PT.gh, 6), sup); b.position.set(gx + s * D, PT.gh / 2, z); scene.add(b);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, D, 6), sup); t.rotation.z = Math.PI / 2; t.position.set(gx + s * D / 2, PT.gh, z); scene.add(t);
  }
  const lm = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42 });
  // 静态：顶网 + 侧网
  const st = [];
  const step = 0.305;
  for (let z = -PT.gz; z <= PT.gz + 0.01; z += step) st.push(gx, PT.gh, z, gx + s * D, PT.gh, z);
  for (let x = 0; x <= D + 0.01; x += step) st.push(gx + s * x, PT.gh, -PT.gz, gx + s * x, PT.gh, PT.gz);
  for (const z of [-PT.gz, PT.gz]) {
    for (let y = 0; y <= PT.gh + 0.01; y += step) st.push(gx, y, z, gx + s * D, y, z);
    for (let x = 0; x <= D + 0.01; x += step) st.push(gx + s * x, 0, z, gx + s * x, PT.gh, z);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(st, 3));
  scene.add(new THREE.LineSegments(sg, lm));
  // 动态：后网（进球时鼓包抖动）
  const NZ = 25, NY = 9, pts = [];
  const P = (iy, iz) => [(iy / (NY - 1)) * PT.gh, -PT.gz + (iz / (NZ - 1)) * PT.gz * 2];
  for (let iy = 0; iy < NY; iy++) for (let iz = 0; iz < NZ - 1; iz++) pts.push(P(iy, iz), P(iy, iz + 1));
  for (let iz = 0; iz < NZ; iz++) for (let iy = 0; iy < NY - 1; iy++) pts.push(P(iy, iz), P(iy + 1, iz));
  const arr = new Float32Array(pts.length * 3);
  pts.forEach(([y, z], i) => { arr[i * 3] = gx + s * D; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z; });
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const back = new THREE.LineSegments(bg, lm); back.frustumCulled = false; scene.add(back);
  return {
    update(t, hy, hz) {
      const a = bg.attributes.position.array;
      const amp = t < 3 ? 0.75 * Math.exp(-t * 2.2) * (0.55 + 0.45 * Math.cos(t * 13)) : 0;
      for (let i = 0; i < pts.length; i++) {
        const dy = pts[i][0] - hy, dz = pts[i][1] - hz;
        const edge = Math.min(1, (PT.gh - pts[i][0]) * 1.5) * Math.min(1, (PT.gz - Math.abs(pts[i][1])) * 1.2);
        a[i * 3] = gx + s * (D + amp * edge * Math.exp(-(dy * dy + dz * dz) / 2.2));
      }
      bg.attributes.position.needsUpdate = true;
    },
  };
}

export function buildStadium(scene, colors) {
  scene.background = new THREE.Color(0x05070d);
  scene.fog = new THREE.Fog(0x05070d, 140, 300);
  scene.add(new THREE.HemisphereLight(0xe6eeff, 0x35523a, 1.25));
  const dl = new THREE.DirectionalLight(0xffffff, 1.5); dl.position.set(20, 60, 40); scene.add(dl);
  const dl2 = new THREE.DirectionalLight(0xcfe0ff, 0.6); dl2.position.set(-30, 40, -40); scene.add(dl2);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshBasicMaterial({ color: 0x0b0e14 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.04; scene.add(ground);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(126, 88), new THREE.MeshBasicMaterial({ color: 0x27303b }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.02; scene.add(apron);
  const pt = pitchTexture();
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(pt.MW, pt.MH), new THREE.MeshBasicMaterial({ map: pt.tex }));
  pitch.rotation.x = -Math.PI / 2; scene.add(pitch);

  const nets = [buildGoal(scene, -1), buildGoal(scene, 1)];

  // 角旗
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.6, 6), new THREE.MeshBasicMaterial({ color: 0xf0f0f0 }));
    pole.position.set(sx * 52.5, 0.8, sz * 34); scene.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.3), new THREE.MeshBasicMaterial({ color: 0xffd23c, side: THREE.DoubleSide }));
    flag.position.set(sx * 52.5 - sx * 0.24, 1.42, sz * 34); scene.add(flag);
  }

  // 看台
  const crowds = [];
  const mk = (w) => { const t = crowdTexture(colors, w); crowds.push(t); return t; };
  const Y0 = 1.3, Y1 = 17.5, ZA = 42, ZB = 69, XA = 63, XB = 90;
  const wall = new THREE.MeshBasicMaterial({ color: 0x151a24 });
  for (const s of [-1, 1]) {
    const t = mk([0.34, 0.1]);
    t.repeat.set(1.9, 1.05);
    scene.add(standQuad([-66, Y0, s * ZA], [66, Y0, s * ZA], [66, Y1, s * ZB], [-66, Y1, s * ZB], t, 1.9, 1.05));
    const fw = new THREE.Mesh(new THREE.BoxGeometry(132, Y0, 0.5), wall); fw.position.set(0, Y0 / 2, s * ZA); scene.add(fw);
    if (s > 0) continue;      // 主机位就架在 +z 看台上方，这一侧不盖顶棚，免得挡镜头
    const roof = new THREE.Mesh(new THREE.BoxGeometry(140, 0.7, 18), new THREE.MeshBasicMaterial({ color: 0x0f131b }));
    roof.position.set(0, 23.5, s * (ZB - 5)); scene.add(roof);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(140, 0.25, 0.3), new THREE.MeshBasicMaterial({ color: 0xdfe9ff }));
    strip.position.set(0, 23.1, s * (ZB - 14)); scene.add(strip);
    const backw = new THREE.Mesh(new THREE.BoxGeometry(140, 8, 0.6), wall); backw.position.set(0, Y1 + 3.2, s * (ZB + 0.3)); scene.add(backw);
  }
  [-1, 1].forEach((s, i) => {
    const t = mk(i === 0 ? [0.62, 0.02] : [0.06, 0.55]);
    scene.add(standQuad([s * XA, Y0, 44], [s * XA, Y0, -44], [s * XB, Y1, -44], [s * XB, Y1, 44], t, 1.3, 1.05));
    const fw = new THREE.Mesh(new THREE.BoxGeometry(0.5, Y0, 88), wall); fw.position.set(s * XA, Y0 / 2, 0); scene.add(fw);
    const backw = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 96), wall); backw.position.set(s * (XB + 0.3), Y1 + 3.2, 0); scene.add(backw);
  });
  // 四角填充
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const t = crowds[0];
    scene.add(standQuad([sx * 66, Y0, sz * ZA], [sx * XA, Y0, sz * 44], [sx * XB, Y1, sz * 44], [sx * 66, Y1, sz * ZB], t, 0.5, 1.05));
  }

  // 广告牌（LED 滚动）
  const ad = adTexture();
  const adMat = new THREE.MeshBasicMaterial({ map: ad });
  const dark = new THREE.MeshBasicMaterial({ color: 0x0c0f15 });
  const board = (len, x, z, ry, rep) => {
    const geo = new THREE.PlaneGeometry(len, 0.95);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
    const m = new THREE.Mesh(geo, adMat); m.position.set(x, 0.5, z); m.rotation.y = ry; scene.add(m);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.95), dark); b.position.set(x, 0.5, z); b.rotation.y = ry + Math.PI; scene.add(b);
  };
  board(104, 0, -37.6, 0, 2); board(104, 0, 37.6, Math.PI, 2);
  board(26, -57, -21, Math.PI / 2, 0.5); board(26, -57, 21, Math.PI / 2, 0.5);
  board(26, 57, -21, -Math.PI / 2, 0.5); board(26, 57, 21, -Math.PI / 2, 0.5);

  // 灯塔与眩光
  const glow = glowTexture();
  const glows = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(1.2, 40, 1.2), new THREE.MeshBasicMaterial({ color: 0x1a202b }));
    pole.position.set(sx * 80, 20, sz * 60); scene.add(pole);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 0.6), new THREE.MeshBasicMaterial({ color: 0xf4f8ff }));
    panel.position.set(sx * 80, 41, sz * 60); panel.lookAt(0, 0, 0); scene.add(panel);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9, fog: false }));
    sp.position.set(sx * 79, 41, sz * 59); sp.scale.set(46, 46, 1); scene.add(sp); glows.push(sp);
  }

  // 看台闪光灯
  const N = 900, fp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const side = (Math.random() * 4) | 0, u = Math.random(), v = Math.random();
    const y = Y0 + (Y1 - Y0) * v + 1;
    if (side < 2) { const s = side ? 1 : -1; fp[i * 3] = -64 + 128 * u; fp[i * 3 + 1] = y; fp[i * 3 + 2] = s * (ZA + (ZB - ZA) * v); }
    else { const s = side === 2 ? 1 : -1; fp[i * 3] = s * (XA + (XB - XA) * v); fp[i * 3 + 1] = y; fp[i * 3 + 2] = -42 + 84 * u; }
  }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  const flashes = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  flashes.frustumCulled = false; scene.add(flashes);

  let excite = 0;
  return {
    nets,
    setExcite(v) { excite = Math.max(excite, v); },
    update(time, dt) {
      excite = Math.max(0, excite - dt * 0.22);
      ad.offset.x = time * 0.012;
      const j = Math.sin(time * 11) * 0.006 * Math.min(1, excite * 1.4);
      for (const t of crowds) t.offset.y = j;
      const cnt = Math.round(6 + excite * 150);
      fg.setDrawRange((Math.random() * (N - cnt)) | 0, cnt);
      return excite;
    },
  };
}

// 转播机位（直播）与回放机位
import { clamp } from '../sim/util.js';
import { PF, F_BALL } from '../sim/engine.js';

export class CamRig {
  constructor(camera) { this.c = camera; this.tx = 0; this.ty = 0; this.tz = 0; this.fov = 25; this.px = 0; this.py = 27; this.pz = 64; this.first = true; this.shake = 0; this.aspectK = 1; }
  snap() { this.first = true; }

  _apply(px, py, pz, lx, ly, lz, fov, dt, kp) {
    const c = this.c;
    if (this.first) { this.px = px; this.py = py; this.pz = pz; this.fov = fov; this.first = false; }
    const k = 1 - Math.exp(-dt * kp);
    this.px += (px - this.px) * k; this.py += (py - this.py) * k; this.pz += (pz - this.pz) * k;
    this.fov += (fov - this.fov) * (1 - Math.exp(-dt * 2.4));
    let sx = 0, sy = 0;
    if (this.shake > 0.001) { sx = (Math.random() - 0.5) * this.shake; sy = (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-dt * 5); }
    c.position.set(this.px + sx, this.py + sy, this.pz);
    c.lookAt(lx, ly, lz);
    const fv = this.fov * this.aspectK;      // 竖屏/窄屏时加大垂直视角，保证横向看得到足够的球场
    if (Math.abs(c.fov - fv) > 0.01) { c.fov = fv; c.updateProjectionMatrix(); }
  }

  live(f, hint, dt) {
    let fx = f[F_BALL], fy = f[F_BALL + 1], fz = f[F_BALL + 2];
    if (hint.focus >= 0) { fx = f[hint.focus * PF]; fz = f[hint.focus * PF + 1]; fy = 1; }
    if (this.first) { this.tx = fx; this.ty = fy; this.tz = fz; }
    const k = 1 - Math.exp(-dt * 4.2);
    this.tx += (fx - this.tx) * k; this.ty += (fy - this.ty) * k; this.tz += (fz - this.tz) * k;
    const up = hint.up || 0;
    const ly = 0.8 + (up ? this.ty * 0.36 * up : Math.min(this.ty * 0.2, 1.6));
    const fov = 23 - hint.zoom * 7 + up * Math.min(9, this.ty * 0.75);
    let lx = this.tx, lz = this.tz * (hint.focus >= 0 ? 0.95 : 0.72);
    if (hint.aim) { lx += (hint.aim.x - lx) * hint.aim.w; lz += (hint.aim.z - lz) * hint.aim.w; }
    this._apply(clamp(lx * 0.8, -40, 40), 27, 64, lx, ly, lz, fov, dt, 30);
  }

  // info: { dir, origin:{x,z}, shooter }
  replay(type, f, info, dt) {
    const bx = f[F_BALL], by = f[F_BALL + 1], bz = f[F_BALL + 2], d = info.dir, o = info.origin;
    if (this.first) { this.tx = bx; this.ty = by; this.tz = bz; }
    const k = 1 - Math.exp(-dt * 7);
    this.tx += (bx - this.tx) * k; this.ty += (by - this.ty) * k; this.tz += (bz - this.tz) * k;
    const gx = d * 52.5;
    if (type === 'behind') {
      const pz = clamp(-o.z * 0.4, -9, 9);
      this._apply(d * 60.6, 5.2, pz, this.tx * 0.75 + o.x * 0.25, 1 + this.ty * 0.5, this.tz * 0.75 + o.z * 0.25, 36, dt, 3);
    } else if (type === 'low') {
      const s = o.z > 12 ? -1 : 1;
      const mx = (o.x + gx) / 2;
      this._apply(clamp(this.tx * 0.6 + mx * 0.4 - d * 3, -50, 50), 1.5, clamp(this.tz + s * 15, -36, 36), this.tx, clamp(this.ty * 0.8, 1.1, 4.2), this.tz, 32, dt, 2.5);
    } else if (type === 'follow') {
      const dl = Math.hypot(gx - o.x, -o.z) || 1, ux = (gx - o.x) / dl, uz = -o.z / dl;
      this._apply(o.x - ux * 12 - uz * 2.5, 3.6, o.z - uz * 12 + ux * 2.5, this.tx, Math.max(1, this.ty * 0.9), this.tz, 38, dt, 4);
    } else {      // high：跟在进攻方向身后的高机位
      this._apply(this.tx - d * 27, 17, this.tz * 0.55 + 11, this.tx + d * 7, 0.5, this.tz, 32, dt, 3);
    }
  }
}

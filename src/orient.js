// 手机横屏适配（兜底提示 + 暂停 + 全屏锁定 + 微信里靠重力感应转画面）：
//   兜底：手机竖屏时盖一层「请横过来」并暂停比赛
//   能锁就锁：点开始时全屏 + screen.orientation.lock（安卓 Chrome / Edge）
//   锁不了就转画面：微信默认锁竖屏，靠重力感应判断手机其实是横着拿的，把整个 #app 旋转 90°
// 页面里所有内容都在 #app 里，#app 永远是横的；其他代码用 view.w / view.h 和 CSS 的 --vw / --vh，不直接用 innerWidth
const root = document.documentElement, app = document.getElementById('app');
const UA = navigator.userAgent;
export const IS_IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const IS_TOUCH = matchMedia('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad|MicroMessenger/.test(UA);
const FS_EL = document.documentElement;
const reqFS = FS_EL.requestFullscreen || FS_EL.webkitRequestFullscreen;
const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

export const view = { w: innerWidth, h: innerHeight, forced: 0, blocked: false, cmp: false };
let tilt = null, tiltAt = 0, gotMotion = false, manual = 0, last = '';

function apply() {
  const W = innerWidth, H = innerHeight, portrait = H > W;
  let f = 0;
  if (IS_TOUCH && portrait) {
    if (manual) f = manual;
    else if (tilt === 90 || tilt === -90) {
      // 手机横拿 0.8 秒后窗口还是竖的 → 被 App 锁住了，自己转画面；已经在转的状态下换方向就立刻换
      if (view.forced || performance.now() - tiltAt >= 800) f = tilt;
    }
  }
  if (!portrait) manual = 0;
  const w = f ? H : W, h = f ? W : H;
  view.w = w; view.h = h; view.forced = f; view.blocked = IS_TOUCH && portrait && !f; view.cmp = IS_TOUCH || h <= 520;
  app.style.width = w + 'px'; app.style.height = h + 'px';
  app.style.transform = f === 90 ? `translateX(${W}px) rotate(90deg)` : f === -90 ? `translateY(${H}px) rotate(-90deg)` : 'translateZ(0)';
  root.style.setProperty('--vw', w / 100 + 'px'); root.style.setProperty('--vh', h / 100 + 'px');
  root.classList.toggle('mob', view.cmp);
  root.classList.toggle('blocked', view.blocked);
  root.classList.toggle('forced', !!f);
  const sig = [w, h, f, view.blocked].join();
  if (sig !== last) { last = sig; dispatchEvent(new Event('appresize')); }
}

function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null) return;
  gotMotion = true;
  const s = IS_IOS ? -1 : 1, x = a.x * s, y = a.y * s;
  let t = tilt;
  if (Math.abs(x) > 6 && Math.abs(x) > Math.abs(y) + 2) t = x > 0 ? 90 : -90;      // 横拿
  else if (Math.abs(y) > 6 && Math.abs(y) > Math.abs(x) + 2) t = 0;                // 竖拿；平放时保持上一次
  if (t !== tilt) { tilt = t; tiltAt = performance.now(); apply(); setTimeout(apply, 850); }
}

// 全屏 + 锁横屏：必须在用户点击里调用；微信安卓能全屏（盖住标题栏）但锁不了方向，iPhone 不支持元素全屏
export function goFull() {
  if (!IS_TOUCH || !reqFS || fsOn()) return;
  try {
    const p = reqFS.call(FS_EL);
    const lock = () => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* 不支持 */ } };
    if (p && p.then) p.then(lock).catch(() => {}); else lock();
  } catch (e) { /* 不支持 */ }
}
function toggleFull() {
  if (fsOn()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  else goFull();
}

root.classList.toggle('touch', IS_TOUCH);
addEventListener('resize', apply);
addEventListener('orientationchange', () => { apply(); setTimeout(apply, 300); });
if (IS_TOUCH) {
  addEventListener('devicemotion', onMotion);
  // 先直接监听；1.5 秒没数据、又有授权接口（iOS 13+）才显示授权按钮
  setTimeout(() => {
    if (gotMotion || typeof DeviceMotionEvent === 'undefined' || typeof DeviceMotionEvent.requestPermission !== 'function') return;
    document.getElementById('rotPerm').hidden = false;
  }, 1500);
  document.getElementById('rotPerm').addEventListener('click', () => {
    DeviceMotionEvent.requestPermission().then((r) => { if (r === 'granted') document.getElementById('rotPerm').hidden = true; }).catch(() => {});
  });
  document.getElementById('rotManual').addEventListener('click', () => { manual = 90; apply(); goFull(); });
  // 第一次点「开始」类按钮时顺手全屏
  document.addEventListener('click', (e) => { if (e.target.closest('#bCareer, #bNew, #bFriendly, #bStart, #pickClubs button')) goFull(); }, true);
  if (reqFS) {
    const b = document.getElementById('bFull');
    b.hidden = false;
    b.addEventListener('click', toggleFull);
    const sync = () => { b.textContent = fsOn() ? '退出全屏' : '全屏'; };
    document.addEventListener('fullscreenchange', sync); document.addEventListener('webkitfullscreenchange', sync);
  }
}
apply();

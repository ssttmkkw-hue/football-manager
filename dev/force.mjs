// 强制上演各种战术事件，确认能演完、不出 NaN：node dev/force.mjs [场景名] [-v]
import { newMatch } from '../src/sim/flow.js';
import { step } from '../src/sim/engine.js';
import { CLUBS } from '../src/sim/teams.js';

const SC = {
  ctr_through: (M) => { M.forceCounter = 'through'; }, ctr_switch: (M) => { M.forceCounter = 'switch'; }, ctr_relay: (M) => { M.forceCounter = 'relay'; },
  ctr_drive: (M) => { M.forceCounter = 'drive'; }, ctr_offside: (M) => { M.forceCounter = 'offside'; }, ctr_foul: (M) => { M.forceCounter = 'foul'; },
  ditch_foul: (M) => { M.forceCounter = 'through'; M.forceDitch = 'foul'; }, ditch_clean: (M) => { M.forceCounter = 'through'; M.forceDitch = 'clean'; },
  box_foul: (M) => { M.forceBox = 'foul'; M.forceCard = 'none'; }, box_clean: (M) => { M.forceBox = 'clean'; },
  red: (M) => { M.forceCard = 'red'; }, yellow2: (M) => { M.forceCard = 'yellow'; for (const t of M.teams) for (const p of t.players) if (p.role !== 'GK') p.yel = 1; },
  build: (M) => { M.forceBuild = true; }, overTop: (M) => { M.forceOver = true; },
  wingTriangle: (M) => { M.forcePlay = 'wingTriangle'; }, underlapCutback: (M) => { M.forcePlay = 'underlapCutback'; },
};
const only = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null, verbose = process.argv.includes('-v');
for (const [name, setup] of Object.entries(SC)) {
  if (only && name !== only) continue;
  const res = [];
  for (let seed = 1; seed <= 4; seed++) {
    const M = newMatch({ home: CLUBS[seed % 8], away: CLUBS[(seed + 3) % 8], style: 1, seed: seed * 311 });
    M.classicCd = 999;
    setup(M);
    const c0 = { ...M.cnt }, says = [];
    let g = 0, t0 = -1, hit = '';
    while (!M.done && g++ < 40000) {
      if (name.startsWith('ditch') && !M.forceCounter && t0 < 0 && !hit) M.forceCounter = 'through';
      if (name.startsWith('ctr_') && !M.forceCounter && t0 < 0) M.forceCounter = name.slice(4);
      step(M);
      for (const e of M.events) { if (e.type === 'say') says.push(e.text); if (e.type === 'card') hit += `[${e.color}${e.second ? '2' : ''}]`; if (e.type === 'sentOff') hit += `[men${e.men}]`; }
      M.events.length = 0;
      if (g % 7 === 0) for (let i = 0; i < M.frame.length; i++) if (!Number.isFinite(M.frame[i])) throw new Error('NaN ' + name + ' seed ' + seed);
      const key = { ctr_through: 'counter_through', ctr_switch: 'counter_switch', ctr_relay: 'counter_relay', ctr_drive: 'counter_drive', ctr_offside: 'ctr_offside', ctr_foul: 'ctr_foul',
        ditch_foul: 'box_ditch', ditch_clean: 'box_ditch', box_foul: 'box_tackle', box_clean: 'box_tackle', red: 'card_red', yellow2: 'card_second', build: 'build', overTop: 'overTop',
        wingTriangle: 'move_wingTriangle', underlapCutback: 'move_underlapCutback' }[name];
      if (t0 < 0 && M.cnt[key] > (c0[key] || 0)) { t0 = g; if (name.startsWith('ditch')) M.forceDitch = null; if (name === 'red') M.forceCard = null; }
      if (t0 >= 0 && g - t0 > (name === 'red' || name === 'yellow2' ? 3000 : 900)) break;
    }
    res.push(t0 < 0 ? 'MISS' : `ok@${(t0 / 60).toFixed(0)}s${hit}`);
    if (verbose && seed === 1) console.log(says.slice(-14).join('\n'));
    if (name === 'red' && t0 >= 0) res[res.length - 1] += ` men ${M.teams[0].men}/${M.teams[1].men} score ${M.score.join('-')}`;
  }
  console.log(name.padEnd(16), res.join('  '));
}

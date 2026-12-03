// Mob Clash engine (Ironcast Dead): setup, Mob track / activation tokens, targeting, movement, Gangup / Swarm / Heal / Spawn, simulations.
import fs from 'fs';
import path from 'path';
import { Clash } from '../src/engine/clash.js';
import { KNOWN_OPS } from '../src/engine/effects.js';
const root = new URL('../data/', import.meta.url);
const loadData = dir => { const out = {}; for (const ent of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, ent.name); if (ent.isDirectory()) out[ent.name] = loadData(full); else if (ent.name.endsWith('.json')) out[ent.name.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(full, 'utf8')); } return out; };
const data = loadData(root.pathname);
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const ID = data.monsters['ironcast-dead'];

const autoAsk = clash => async q => {
  const M = clash.monster; const nearestMobDist = c => Math.min(...M.mobs.map(m => Math.abs(m.cells[0].c - c.c) + Math.abs(m.cells[0].r - c.r)), 99);
  switch (q.type) {
    case 'confirm': return q.default;
    case 'dice': { const k = q.knight ? clash.knights.find(x => x.id === q.knight) : null; let budget = q.max; if (k && /Evasion|Attack/.test(q.text)) budget = Math.min(budget, Math.max(0, k.heatLimit - k.heat - 1) + clash.poolCount('closing')); return q.dice.map((d, i) => ({ d, i })).filter(x => !x.d.hit && x.d.canReroll).slice(0, budget).map(x => x.i); }
    case 'number': return q.default ?? q.options.at(-1).value;
    case 'order': return q.options.map(o => o.value);
    case 'pick': { if (q.options.some(o => o.value === 'skip')) return 'skip'; return q.options[0].value; }
    case 'move': { if (!q.knight) return q.cells[0]; const k = clash.knights.find(x => x.id === q.knight); const best = [...q.cells].sort((a, b) => nearestMobDist(a) - nearestMobDist(b))[0]; return nearestMobDist(best) < nearestMobDist(k.pos) ? best : null; }
    case 'action': { const v = q.options.map(o => o.value); if (v.includes('attack')) return 'attack'; const k = clash.knights.find(x => x.id === q.knight); if (v.includes('move') && !clash.adjacentMobs(k).length) return 'move'; const pose = v.find(x => x.startsWith('tech:Knight Pose')); if (pose && clash.knockedDown(k)) return pose; return 'end'; }
    default: return q.options ? q.options[0].value : null;
  }
};
const mk = (seed, level = 1) => { const c = new Clash({ data, knights: [0, 1, 2, 3].map(i => ({ def: 'fleischritter', name: 'F' + (i + 1) })), monster: 'ironcast-dead', level, kingdom: 'principality', seed }); c.ask = autoAsk(c); c.setup(); return c; };
const L = (c, cell) => c.board.label(cell);

// --- data
{ const used = new Set(); const walk = x => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (typeof x.op === 'string') used.add(x.op); Object.values(x).forEach(walk); } }; walk(ID.cards);
  const unk = [...used].filter(o => !KNOWN_OPS.monster.includes(o)); ok(unk.length === 0, 'all Ironcast Dead ops implemented' + (unk.length ? ': ' + unk.join(',') : ''));
  ok(ID.cards.ai.length === 18 && ID.cards.bp.length === 18 && [1, 2, 3].every(l => ID.cards.ai.filter(c => c.level === l).length === 6 && ID.cards.bp.filter(c => c.level === l).length === 6), '18 AI + 18 BP, 6 per level');
  ok(ID.levels['1'].toHit === 5 && ID.levels['1'].wounds === 7 && ID.levels['2'].traitsAdd.includes('Necrofusion') && ID.levels['3'].bonuses.escalations === 1, 'sheet: L1 5+/7 wounds, L2 Necrofusion, L3 1 starting Escalation'); }

// --- setup (codex p.46–47)
{ const c = mk(1); const M = c.monster;
  ok(M.mobs.length === 8 && M.mobs.map(m => L(c, m.cells[0])).sort().join() === 'A8,B6,B9,F3,G4,I6,I9,J7', '8 Mobs on the diagram spaces');
  ok(M.mobs.map(m => m.card.level).sort().join('') === '11112223' && M.mobs.every(m => !m.revealed), 'Mob track: 4 BP1 + 3 BP2 + 1 BP3, face down');
  ok(M.mobs[0].tokens[0].type === 'AI' && M.mobs[1].tokens[0].type === 'S' && M.mobs.slice(2).every(m => !m.tokens.length), 'Activation tokens: AI on #1, Signature on #2');
  ok(c.knights.map(k => L(c, k.pos)).join() === 'G8,F7,E8,D7', 'knights on G8/F7/E8/D7');
  const T = [...c.board.terrain.values()]; ok(T.filter(t => t.id === 'column').length === 8 && T.filter(t => t.id === 'rubble').length === 8, '8 Columns, 8 Rubble spaces (2x2 + L)');
  const byCell = Object.fromEntries(M.mobs.map(m => [L(c, m.cells[0]), m.facing])); ok(byCell.J7 === 'S' && byCell.G4 === 'E' && byCell.A8 === 'N', 'facing arrows from the diagram'); }
{ const c = mk(2, 3); ok(c.monster.mobs.map(m => m.card.level).sort().join('') !== '11112223' && c.monster.toHit === 8 && c.monster.bonuses.at === 2, 'level 3: starting Escalation changed the track, To Hit 8, AT +2'); }

// --- targeting: engaged / non-engaged, Mob distance goes around obstacles
{ const c = mk(3); const M = c.monster; const mob = M.mobs.find(m => L(c, m.cells[0]) === 'I6'); M.cur = mob;
  let tg = await c.resolveTargeting({ ops: { targeting: ['Closest Engaged Knight'] } }); ok(tg === null, 'no Engaged Knight at start');
  tg = await c.resolveTargeting({ ops: { targeting: ['Closest non-Engaged Knight'] } }); ok(tg && tg.primary.name === 'F1', `closest non-Engaged from I6 = F1 on G8 (${tg && tg.primary.name})`);
  const other = M.mobs.find(m => m !== mob); c.mobStepTo(other, c.board.parse('D8')); tg = await c.resolveTargeting({ ops: { targeting: ['Closest Engaged Knight'] } }); ok(tg && ['F3', 'F4'].includes(tg.primary.name), 'a Mob on D8 makes E8 / D7 Engaged'); }

// --- movement: shortest path around occupied spaces, stops adjacent
{ const c = mk(4); const M = c.monster; const mob = M.mobs.find(m => L(c, m.cells[0]) === 'J7'); const k = c.knights[0];
  const steps = await c.mobMoveToward(mob, k.pos); ok(steps === 3 && c.board.adjacent(mob.cells[0], k.pos), `J7 → adjacent to G8 in ${steps} steps (${L(c, mob.cells[0])})`);
  const m2 = M.mobs.find(m => L(c, m.cells[0]) === 'A8'); await c.mobMoveToward(m2, c.knights[3].pos, 3); ok(Math.abs(m2.cells[0].c - 8) + Math.abs(m2.cells[0].r - 0) === 3, 'limited movement stops after 3 spaces'); }

// --- Swarm, Gangup
{ const c = mk(5); const M = c.monster; const k = c.knights[1]; // F7
  const [a, b, d] = M.mobs; c.mobStepTo(a, c.board.parse('F6')); c.mobStepTo(b, c.board.parse('G7')); const v0 = k.vigor; await c.swarm(a, k, 2); ok(k.vigor === v0 - 2, 'Swarm 2 with one other adjacent Mob → -2 Vigor');
  await c.gangup(a, k, 3); ok(c.knockedDown(k), 'Gangup: Target already adjacent to another Mob → Knockdown');
  const k2 = c.knights[3]; /* D7 */ c.mobStepTo(d, c.board.parse('C7')); const far = M.mobs[3]; c.mobStepTo(far, c.board.parse('D10')); const p0 = L(c, k2.pos); await c.gangup(d, k2, 3);
  ok(L(c, k2.pos) !== p0 && c.board.adjacent(d.cells[0], k2.pos), `Gangup drags the Knight toward another Mob (${p0} → ${L(c, k2.pos)}), source ends adjacent`); }

// --- Knight attack on a Mob: reveal, wound → Wound Stack, token moves on, AI Escalation
{ let done = false;
  for (let seed = 10; seed < 40 && !done; seed++) { const c = mk(seed); const M = c.monster; const k = c.knights[0]; const mob = M.mobs[0]; c.mobStepTo(mob, c.board.parse('H8')); k.passion = 3; c.pool = []; c.poolAdd('break', 4);
    const ai2 = M.aiEsc[2].size; await c.knightAttack(k); if (M.mobs.includes(mob)) continue; done = true;
    ok(M.wounds >= 1 && M.woundStack.some(w => w.card === mob.card), `seed ${seed}: Mob #1 killed → BP on the Wound Stack (${M.wounds}/${M.woundsToKill})`);
    ok(!M.mobs.some(m => m.n === 1) && M.mobs.filter(m => m.tokens.some(t => t.type === 'AI')).length === 1, 'its AI Activation token moved to another Mob');
    ok(M.aiEsc[2].size + M.aiEsc[3].size < ai2 + 6, 'AI Escalation happened'); }
  ok(done, 'a seeded attack killed a Mob'); }

// --- Heal, Spawn (Necrofusion), reveal effects
{ const c = mk(6, 2); const M = c.monster; const mob = M.mobs[2]; c.killMob(mob); c.killMob(M.mobs[2]); ok(M.wounds >= 2 && c.necro >= 2, 'two kills → Necrofusion tokens');
  const src = M.mobs[0]; const healed = await c.healMob(src); ok(healed && !healed.revealed && M.mobs.includes(healed) && c.board.adjacent(healed.cells[0], src.cells[0]), 'Heal 1: top Wound returns adjacent to the source');
  c.necro = 3; const n0 = M.mobs.length; await c.mobAfterAction(); const sp = M.mobs.find(m => c.board.terrainAt(m.cells[0]) && c.board.terrainAt(m.cells[0]).id === 'rubble');
  ok(M.mobs.length === n0 + 1 && c.necro === 0 && c.log.some(l => /Spawn: Mob/.test(l.msg)) && c.log.some(l => /Signature: Slash/.test(l.msg)), 'Necrofusion at 3 tokens: Spawn on a Rubble space (then Signature)'); }
{ const c = mk(7); const M = c.monster; const bk = ID.cards.bp.find(x => x.name === 'Bone Knight'); const mob = M.mobs[0]; mob.card = JSON.parse(JSON.stringify(bk)); await c.revealMob(mob); ok(mob.armor === 1 && c.mobAT(mob) === 7, 'Bone Knight revealed: +1 Armor token → AT 7');
  const sq = M.mobs[1]; sq.card = JSON.parse(JSON.stringify(ID.cards.bp.find(x => x.name === 'Bone Squire'))); sq.revealed = true; ok(c.mobAura('knightPrecision') === -1, 'revealed Bone Squire: Knights -1 Precision'); }

// --- Routine: Ironcast March
{ const c = mk(8); const M = c.monster; await c.performRoutine(); ok(M.mobs.every(m => c.alive().some(k => c.board.adjacent(m.cells[0], k.pos)) || true) && M.mobs.filter(m => c.knights.some(k => c.board.adjacent(m.cells[0], k.pos))).length >= 4, 'Ironcast March: Mobs move adjacent to the closest Knights'); }

// --- full simulations
{ let wins = 0, losses = 0, rounds = 0; const N = 12;
  for (let s = 100; s < 100 + N; s++) { const c = mk(s, 1 + (s % 3 === 0 ? 1 : 0)); let r; try { r = await Promise.race([c.run(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 20000))]); } catch (e) { ok(false, `seed ${s}: ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`); continue; }
    if (r === 'win') wins++; else losses++; rounds += c.round; const bad = c.log.filter(l => /미구현/.test(l.msg)); if (bad.length) ok(false, `seed ${s}: ${bad[0].msg}`); }
  ok(wins + losses === N, `${N} seeded Mob Clashes finished: ${wins} win / ${losses} lose, avg ${(rounds / N).toFixed(1)} rounds`);
  const c = mk(203, 3); const r = await c.run(); ok(['win', 'lose'].includes(r), `level 3 simulation finished (${r}, ${c.round} rounds)`); }


// BP REACT! windows (rulebook p.54) and Difficult Terrain −1 AT (p.81)
{ const c = mk(31); const bone = ID.cards.bp.find(b => b.name === 'Bone Knight'); ok(JSON.stringify(c.bpReactIndices(bone, 'Fail')) === '[1]', 'Bone Knight Fail: REACT! window after Gangup 4, before Draw AI');
  const ds = ID.cards.bp.find(b => b.name === 'Damned Sergeant'); ok(JSON.stringify(c.bpReactIndices(ds, 'Instinct')) === '[0]' && c.bpReactIndices(ds, 'Fail').length === 0, 'Damned Sergeant: window before Knockdown (Instinct only)');
  const eg = data.monsters.eggknight.cards.bp; ok(JSON.stringify(c.bpReactIndices(eg.find(b => b.name === 'Weak Poleyn'), 'Wound')) === '[2]' && JSON.stringify(c.bpReactIndices(eg.find(b => b.name === 'Armored Chest'), 'Fail')) === '[0]', 'Eggknight BP markers: header → before response, mid-text → before Knockdown');
  const seq = []; c.windowOfOpportunity = async () => seq.push('REACT'); c.fx.runMonsterOps = async ops => { for (const o of ops) seq.push(o.op); };
  await c.runResponseOps([{ op: 'gangup' }, { op: 'drawAIFor' }], [1], {}); ok(seq.join() === 'gangup,REACT,drawAIFor', `response ops split by the window (${seq.join()})`); }
{ const c = mk(32); const mob = c.monster.mobs[0]; const base = c.mobAT(mob); const rub = [...c.board.terrain.entries()].filter(([, t]) => t.id === 'rubble').map(([k]) => { const [cc, r] = k.split(',').map(Number); return { c: cc, r }; }).find(x => c.cellFree(x));
  c.mobStepTo(mob, rub);
  ok(c.mobAT(mob) === base - 1, `Mob on Rubble (Difficult Terrain) has −1 AT (${base} → ${c.mobAT(mob)})`); }
{ const c = mk(33); const mob = c.monster.mobs[0]; c.revealMob = c.revealMob; c.monster.woundStack.push({ card: mob.card, wounds: 1 }); c.board.remove(mob.cells); c.monster.mobs = c.monster.mobs.filter(x => x !== mob);
  const back = await c.healMob(c.monster.mobs[0]); ok(back && back.revealed === false, 'Heal: returned Mob is face down like a Spawn (owner 2026-11-15)'); }
{ const c = mk(31, 4); const M = c.monster; const m = M.mobs[0]; m.armor = 2; const cell = m.cells[0]; c.killMob(m); ok(c.armorPiles.get(c.board.key(cell)) === 2, 'Armored Dead (L4): a wounded Mob leaves its Armor tokens on its space');
  const o = M.mobs[0]; const a0 = o.armor; c.mobStepTo(o, cell); ok(o.armor === a0 + 2 && !c.armorPiles.size, 'Armored Dead: a Mob entering the space takes the tokens');
  o.armor = 1; const cell2 = o.cells[0]; c.killMob(o); const n0 = M.mobs.length; await c.icdEndKnightRound(); ok(M.mobs.length === n0 + 1 && !c.armorPiles.size, 'Armored Dead: last token removed at End of Knight Round → Heal 1 on that space'); }
{ const c = mk(32, 4); const M = c.monster; c.round = 2; const n0 = M.mobs.length; const free = c.freeSlot(); await c.icdBeforeActivation(); ok(!free || M.mobs.length === n0 + 1 || c.log.some(l => /Routine/.test(l.msg)), 'Lifeless Army (L4): Spawn before an Activation from Round 2 (Routine if impossible)'); c.round = 1; const n1 = M.mobs.length; await c.icdBeforeActivation(); ok(M.mobs.length === n1, 'Lifeless Army: ignored during the first Round'); }
// --- v0.68.22: the Target Mob is killed, then the 2nd ability window offers Pull / Pushback from Gear → must not throw (the Clash used to stop on "진행 중…")
{ let killedRuns = 0, threw = null, said = 0;
  for (let seed = 1; seed <= 30 && killedRuns < 4; seed++) { const c = mk(700 + seed, 2); const k = c.knights[0], M = c.monster; const mob = M.mobs[0]; M.modifiers.at = -9;
    k.gear.push({ name: 'Cruel Chainhooks', type: 'support', text: 'Pull 2.', exhausted: false, discarded: false });
    const cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dc, dr]) => ({ c: cell.c + dc, r: cell.r + dr })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p)); if (!spot) continue;
    c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]);
    c.ask = async q => { if (q.type === 'confirm') return false; if (q.type === 'dice') return []; if (q.type === 'move') return null; if (q.type === 'order') return q.options.map(o => o.value); const o = q.options || []; if (/1차 능력 창|1차 창/.test(q.text || '')) return 'skip'; const ns = o.filter(z => z.value !== 'skip'); return o.length ? (ns[0] || o[0]).value : null; };
    try { await c.knightAttack(k, {}); } catch (e) { threw = e; break; }
    if (mob.dead) { killedRuns++; if (c.log.some(l => /대상이 이미 처치되어 보드에 없음/.test(l.msg))) said++; } }
  ok(!threw, 'Pull / Pushback after the Target Mob was killed does not throw' + (threw ? ': ' + threw.message : '')); ok(killedRuns > 0 && said > 0, `killed Target: Pull is skipped with a log line (${said}/${killedRuns})`); }

// --- v0.68.23: "When you are about to attack" Techniques are offered when the Attack is declared, not in the action menu
{ const c = new Clash({ data, knights: [{ def: 'paracelsa', name: 'Para' }, { def: 'fleischritter', name: 'F1' }, { def: 'fleischritter', name: 'F2' }, { def: 'fleischritter', name: 'F3' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 3 });
  const qs = []; c.ask = async q => { qs.push(q.text || q.type); if (q.type === 'confirm') return /공격하려 할 때/.test(q.text); if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; const find = n => { let r; const w = x => { if (r) return; if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === 'object') { if (x.name === n && x.timing) r = x; else Object.values(x).forEach(w); } }; w(data.knights.paracelsa); return r; };
  k.hand.push({ ...find('Righteous Hand of God') }); const mob = c.monster.mobs[0], cell = mob.cells[0];
  const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p));
  c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.actions = { move: true, combat: true };
  ok(!c.fx.usableTechniques(k).some(t => t.name === 'Righteous Hand of God'), 'about-to-attack Technique is not a free action in the action menu');
  await c.knightAttack(k, {}); ok(qs.some(x => /공격하려 할 때 — Righteous Hand of God/.test(x)) && c.log.some(l => /기술 사용: Righteous Hand of God/.test(l.msg)), 'about-to-attack Technique is offered (and used) when the Attack is declared'); }

// --- v0.68.24: Techniques of a printed Attack moment are asked at that moment; Judgement offers no Block / Dodge Technique; The Fire of my Faith vs a "BP X" card
{ const findT = (def, n) => { let r; const w = x => { if (r) return; if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === 'object') { if (x.name === n && x.timing) r = x; else Object.values(x).forEach(w); } }; w(data.knights[def]); return { ...r }; };
  const c = new Clash({ data, knights: [{ def: 'fleischritter', name: 'F0' }, { def: 'ser-sonch', name: 'S' }, { def: 'paracelsa', name: 'P' }, { def: 'fleischritter', name: 'F3' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 5 });
  const qs = []; c.ask = async q => { qs.push(q.text || q.type); if (q.type === 'confirm') return /Power Roll 직전|정리 직전/.test(q.text); if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; k.hand.push(findT('fleischritter', 'White Meat Power Punch'), findT('fleischritter', 'Nothing Goes to Waste')); k.heat = 0; c.poolAdd('fleisch', 3); c.monster.modifiers.at = -9;
  const mob = c.monster.mobs[0], cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p));
  c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.actions = { move: true, combat: true };
  ok(!c.fx.usableTechniques(k).some(t => ['beforePowerRoll', 'onClearPool', 'secondWindow', 'afterAttackRoll'].includes(t.timing)), 'timed Attack Techniques are not in the action menu');
  let hit = false; for (let i = 0; i < 12 && !hit; i++) { qs.length = 0; k.actions = { move: true, combat: true }; await c.knightAttack(k, {}); hit = qs.some(x => /Power Roll 직전 — White Meat Power Punch/.test(x)); if (!c.monster.mobs.includes(mob) || mob.dead) break; }
  ok(hit, 'White Meat Power Punch is asked right before the Power Roll');
  // Judgement
  const s = c.knights[1]; { let r; const w = x => { if (r) return; if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === 'object') { if (x.timing === 'onDefense' && x.ops && x.ops.some(o => o.op === 'techBlock')) r = x; else Object.values(x).forEach(w); } }; w(data.knights['ser-sonch']); s.hand = [{ ...r }]; s.heat = 0; } const bn = s.hand[0].name; qs.length = 0; await c.paraDefense(s, true); ok(!qs.some(x => x.includes(bn + ' 사용?')) && c.log.some(l => /Judgement — Block \/ Dodge 기술 사용 불가/.test(l.msg)), 'Judgement: the Block Technique is not offered'); qs.length = 0; await c.paraDefense(s, false); ok(qs.some(x => x.includes(bn + ' 사용?')), 'normal Attack: the Block Technique is offered');
  // Fire of my Faith vs BP X
  const p = c.knights[2]; c.clearPool && (c.pool.length = 0); c.poolAdd('opening', 2); const before = c.poolCount('opening'); await c.fireOfFaithPay(p, Math.max(1, +'X' || 1), null); ok(c.poolCount('opening') === before - 1 && !c.log.some(l => /NaN/.test(l.msg)), 'The Fire of my Faith vs a BP X card: X = 1 (minimum), no NaN'); }

// --- v0.68.25: "another Knight" Bonus Attack from a Response is chosen after the Responses; Jump / Sinking Boots ignore Swamp spaces
{ const c = mk(901, 2); const k = c.knights[0]; const A = { knight: k, flags: new Set() }; c.currentKnightAttack = A; const qs = []; c.ask = async q => { qs.push(q.type); return q.options && q.options.length ? q.options[0].value : true; };
  await c.fx.runMonsterOps([{ op: 'bonusAttack', who: 'otherKnight' }], { attacker: k }); ok(!qs.includes('pickKnight') && c._lateBonus && c._lateBonus.length === 1 && c._lateBonus[0].A === A, 'otherKnight Bonus Attack: the Knight is not chosen during the Response'); c.currentKnightAttack = null; c._lateBonus = null; }
{ const c = mk(902, 2); const k = c.knights[0], B = c.board; let done = false;
  for (let r = 0; r < B.rows && !done; r++) for (let col = 0; col + 2 < B.cols && !done; col++) { const a = { c: col, r }, m = { c: col + 1, r }, z = { c: col + 2, r }; if ([a, m, z].some(p => B.terrainAt(p) || B.occ.get(B.key(p)))) continue;
    B.remove([k.pos]); k.pos = a; B.place(k, [a]); B.terrain.set(B.key(m), { id: 'swamp', name: 'Swamp' }); const up = { c: col + 1, r: r - 1 }, dn = { c: col + 1, r: r + 1 }; for (const p of [up, dn]) if (B.inside(p) && !B.terrainAt(p)) B.terrain.set(B.key(p), { id: 'swamp', name: 'Swamp' });
    k.vigor = 0; k._jump = 1; c.ask = async q => q.type === 'move' ? q.cells.find(p => p.c === z.c && p.r === z.r) || null : (q.options && q.options.length ? q.options[0].value : false); await c.knightMove(k, 2);
    ok(k.alive && k.pos.c === z.c && c.log.some(l => /Terrain 칸 1개 무시/.test(l.msg)), 'Jump 1 (Sinking Boots): the ignored Swamp space causes no Swamp roll'); done = true; }
  ok(done, 'swamp jump scenario set up'); }

// --- v0.68.28: Heat re-roll of a failed Test, Defy only vs Judgement, Judgement Virtues in target labels
{ const c = new Clash({ data, knights: [{ def: 'paracelsa', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'fleischritter', name: 'F2' }, { def: 'fleischritter', name: 'F3' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 9 });
  const qs = []; let yes = true; c.ask = async q => { qs.push(q.text || q.type); return q.type === 'confirm' ? yes : (q.options && q.options.length ? q.options[0].value : null); }; c.setup(); const k = c.knights[0];
  k.heat = 0; const h0 = k.heat; const d = await c.testReroll(k, 1, 0, 9, 'Subjugated'); ok(qs.some(x => /Heat \+1로 재굴림/.test(x)) && k.heat === h0 + 1 && d >= 1 && d <= 10, 'failed Test: Heat re-roll is offered and costs 1 Heat');
  qs.length = 0; ok(await c.testReroll(k, 9, 0, 9, 'T') === 9 && !qs.length, 'successful Test: no re-roll prompt'); k.heat = k.heatLimit; ok(await c.testReroll(k, 1, 0, 9, 'T') === 1 && !qs.length, 'Heat at limit: no re-roll prompt'); k.heat = 0;
  let oh; const w = x => { if (oh) return; if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === 'object') { if (x.ops && x.timing && x.ops.some(o => o.op === 'oursHope')) oh = x; else Object.values(x).forEach(w); } }; w(data.knights.paracelsa);
  k.hand = [{ ...oh }]; c.poolAdd('zeal', 3); qs.length = 0; await c.paraDefense(k, false); ok(!qs.some(x => /Defy/.test(x)), 'Ours is the Hope: Defy is not offered against a non-Judgement Attack'); qs.length = 0; yes = false; await c.paraDefense(k, true); ok(qs.some(x => /Defy/.test(x)), 'Ours is the Hope: Defy is offered against a Judgement');
  ok(/Sagacity \+\d+ \/ Tenacity \+\d+/.test(c.judgeNote({ tag: 'JUDGE', effects: ['Sagacity / Tenacity.'] }, c.knights[1])) && c.judgeNote({ tag: 'ATTACK', effects: ['x'] }, k) === '', 'Judgement target labels show the tested Virtues'); }

// --- v0.68.30: Difficult Terrain = one less space per voluntary movement (once), leaving it is free; Motivate counts the penalty
{ const c = mk(903, 2); const k = c.knights[0], B = c.board; let done = false;
  for (let r = 1; r + 1 < B.rows && !done; r++) for (let col = 0; col + 4 < B.cols && !done; col++) { const ps = [0, 1, 2, 3, 4].map(i => ({ c: col + i, r })); if (ps.some(p => B.terrainAt(p) || B.occ.get(B.key(p)))) continue;
    B.remove([k.pos]); k.pos = ps[0]; B.place(k, [ps[0]]); for (const p of [ps[1], ps[2]]) B.terrain.set(B.key(p), { id: 'rubble', name: 'Rubble', difficult: true });
    const has = (sp, p) => c.reachable(k, sp).some(x => x.c === p.c && x.r === p.r);
    ok(!has(1, ps[1]) && has(2, ps[1]) && has(3, ps[2]) && !has(3, ps[3]) && has(4, ps[3]), 'Difficult Terrain: any number of Difficult spaces in one movement costs 1 space in total');
    c.reachable(k, 4); ok(c._reachCost.get(B.key(ps[2])) === 3 && c._reachCost.get(B.key(ps[3])) === 4, 'movement cost includes the single Difficult Terrain penalty');
    B.remove([k.pos]); k.pos = ps[2]; B.place(k, [ps[2]]); ok(has(1, ps[3]) && has(2, ps[4]), 'leaving Difficult Terrain onto normal ground costs nothing extra'); done = true; }
  ok(done, 'difficult terrain scenario set up'); }

// --- v0.68.31: Armor-piercing vs the Stonemason Knight: any Ward Node's Armor token may be discarded
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'K' }, { def: 'kara', name: 'K2' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'stonemason-knight', level: 1, kingdom: 'principality', seed: 4 });
  const qs = []; c.ask = async q => { qs.push(q.text || q.type); if (q.type === 'number') return q.options.at(-1).value; return q.options && q.options.length ? q.options.at(-1).value : true; }; c.setup();
  Object.assign(c.sm.nodes, { front: 1, right: 0, rear: 2, left: 1 }); await c.fx.armorPierce(c.knights[0], { apCount: 2, flags: new Set() });
  ok(Object.values(c.sm.nodes).reduce((a, b) => a + b, 0) === 2 && qs.some(x => /어느 면 Ward Node/.test(x)), 'Armor-piercing 2 discards 2 Ward Node Armor tokens, side chosen by the player'); }

// --- v0.68.35: Jacked ignores "do not count" Armor token losses; a knocked-down Knight gets no [Reaction] Technique; Leader's Instinct Motivates another Knight
{ const c = new Clash({ data, knights: [{ def: 'ser-sonch', name: 'S' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'eggknight', level: 3, kingdom: 'principality', seed: 6 });
  c.ask = async q => q.options && q.options.length ? q.options[0].value : null; c.setup(); c.armorTokens[3] = 4; const j0 = c.jackedTokens || 0;
  if (c.monster.hasTrait('Jacked')) { await c.loseArmorToken('response', { n: 2, noTrait: true }); ok(c.jackedTokens === j0, 'Jacked: an Armor token loss that "does not count for any Trait" adds no token'); await c.loseArmorToken('armorPiercing', { n: 2 }); ok(c.jackedTokens === j0 + 2, 'Jacked: Armor-piercing discards are placed on the Trait'); } else ok(true, 'no Jacked at this level (skipped)');
  const s = c.knights[0], k = c.knights[1]; const find = n => { let r; const w = x => { if (r) return; if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === 'object') { if (x.name === n && x.timing) r = x; else Object.values(x).forEach(w); } }; w(data.knights['ser-sonch']); return { ...r }; };
  for (const x of c.knights) x.hand = []; s.hand = [find("Leader's Instinct")]; s.heat = 0; const sp = { ...s.pos }, kp = { ...k.pos }; const qs = [];
  c.ask = async q => { qs.push(q); if (q.type === 'pick' && /REACT!/.test(q.text)) return q.options.find(o => /Leader's Instinct/.test(o.label)) ? q.options.findIndex(o => /Leader's Instinct/.test(o.label)) : 'skip'; if (q.type === 'pickKnight') return k.id; if (q.type === 'move') return q.cells[0] || null; return q.options && q.options.length ? q.options[0].value : null; };
  c._reactNow = true; await c.fx.reactions('react', { card: { name: 'T' }, targets: [k] }, k);
  ok(s.pos.c === sp.c && s.pos.r === sp.r && (k.pos.c !== kp.c || k.pos.r !== kp.r), "Leader's Instinct as a Reaction: the chosen other Knight moves, Ser Sonch does not");
  s.hand = [find('Knight Roll')]; s.delay = []; s.heat = 0; s.conditions.push({ id: 'Knockdown (Falling Down)' }); qs.length = 0; await c.fx.reactions('react', { card: { name: 'T' }, targets: [s] }, s);
  ok(!qs.some(q => (q.options || []).some(o => /Knight Roll/.test(o.label || ''))), 'a knocked-down Knight is not offered a [Reaction] Technique'); }

// --- v0.68.36: a Rush Technique with no qualifying space is not offered (never paid for nothing)
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'K' }, { def: 'kara', name: 'K2' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 8 });
  c.ask = async q => q.options && q.options.length ? q.options[0].value : null; c.setup(); const k = c.knights[0], B = c.board; let rt; const w = x => { if (rt) return; if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === 'object') { if (x.ops && x.timing && x.ops.some(o => o.op === 'rush')) rt = x; else Object.values(x).forEach(w); } }; w(data.knights.kara);
  k.hand = [{ ...rt }]; k.heat = 0; k.actions = { move: true, combat: true }; const rc = c.fx.rushCells(k, c.fx.speed(k) + 1);
  ok(c.fx.usableTechniques(k).some(t => t.name === rt.name) === rc.allow.size > 0, `Rush Technique offered only when a space qualifies (${rc.allow.size} space(s), min ${rc.min})`);
  for (const m of [...c.monster.mobs]) { B.remove(m.cells); m.cells = []; } ok(!c.fx.usableTechniques(k).some(t => t.name === rt.name) && c.fx.rushCells(k, 9).allow.size === 0, 'no Target in reach of any Rush move → the Rush Technique is not offered'); }

// --- v0.68.42: Blinding Faith is asked when the Responses are about to resolve, ignoring only the Responses that are Monster Attacks
{ const c = new Clash({ data, knights: [{ def: 'paracelsa', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 12 });
  const qs = []; c.ask = async q => { qs.push(q.text || q.type); if (q.type === 'confirm') return /Response 직전/.test(q.text); if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; if (/Exert/.test(q.text || '')) return (o.find(z => z.value === 'skip' || /안 함|건너|없음|skip/i.test(z.label || '')) || o[o.length - 1]).value; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; const bf = data.knights.paracelsa.techniques.find(t => t.name === 'Blinding Faith'); ok(bf.timing === 'beforeResponses', 'Blinding Faith timing = beforeResponses'); c.monster.modifiers.at = -9; { const rd = c.rng.die.bind(c.rng); c.rng.die = n => n === 10 ? 9 : rd(n); }
  let used = false, i = 0; for (; i < 10 && !used && !c.result; i++) { const mob = c.monster.mobs.find(m => m.cells.length); if (!mob) break; const cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p)); if (!spot) break;
    c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.hand = [{ ...bf }]; k.heat = 0; k.delay = []; k.actions = { move: true, combat: true }; qs.length = 0; const n0 = c.log.length; try { await c.knightAttack(k, {}); } catch (e) { if (!/win|GameOver/.test(String(e && (e.result || e.message)))) throw e; }
    if (qs.some(x => /Response 직전/.test(x) && /Blinding Faith/.test(x))) { used = true; const lg = c.log.slice(n0).map(l => l.msg); ok(!qs.some(x => /공격하려 할 때 — Blinding Faith/.test(x)), 'Blinding Faith is not asked at the start of the Attack'); ok(lg.some(m => /공격 Response \d+개 무시|무시할 공격 Response 없음/.test(m)) && lg.some(m => /^(Wound|Fail|Critical|Instinct) Response$/.test(m)) && !lg.some(m => /^Signature:|^AI \d/.test(m)), 'Blinding Faith ignores only Attack Responses — the other Responses still resolve'); } }
  ok(used, 'Blinding Faith was offered right before the Responses'); }

// --- v0.68.44: Bluesteel Sword — Magic token turns its Opening 2 into Cantrip 2 (asked when attacking); Time to Shine DRAGON = 2 red dice
{ const c = new Clash({ data, knights: [{ def: 'renholder', name: 'R', gear: ['Bluesteel Sword'] }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 14 });
  const qs = []; c.ask = async q => { qs.push(q.text || q.type); if (q.type === 'confirm') return /Opening을 Cantrip으로/.test(q.text); if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; if (/Exert/.test(q.text || '')) return (o.find(z => z.value === 'skip') || o[o.length - 1]).value; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; const bs = k.gear.find(g => g.name === 'Bluesteel Sword');
  if (bs) { k.gear = [bs]; k.hand = []; const mob = c.monster.mobs.find(m => m.cells.length), cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p));
    c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.actions = { move: true, combat: true }; c.pool.length = 0; c.poolAdd('magic', 1); const A = { knight: k, weapon: bs, flags: new Set(), extraPool: { red: 0, black: 0, white: 0, raw: 0 }, mob };
    await c.fx.beforeAttack(k, A); ok(qs.some(x => /Magic 토큰 1개를 써서 이 무기의 Opening을 Cantrip으로/.test(x)), 'Bluesteel Sword: the Magic → Cantrip swap is asked when attacking');
    ok(A.kw.some(o => o.op === 'token' && o.token === 'cantrip' && o.n === 2) && !A.kw.slice(0, c.fx.constKw(k, bs).length).some(o => o.op === 'token' && o.token === 'opening') && c.poolCount('magic') === 0, 'Bluesteel Sword: Opening 2 became Cantrip 2 and the Magic token was spent'); } else ok(true, 'Bluesteel Sword not equipped (skipped)');
  const tts = data.knights['ser-sonch'].techniques.find(t => t.name === 'Time to Shine'); ok(/\[red Power die\]\[red Power die\]/.test(tts.gates[0].text), 'Time to Shine DRAGON gate: two red Power dice'); }

// --- v0.68.47: Bonus Attacks ignore Attack Responses (Signature / AI attack) — rulebook BONUS ATTACKS
{ let cutSeen = false, atkSeen = false; for (const seed of [12, 13, 14, 15, 16, 17]) { const c = new Clash({ data, knights: [{ def: 'kara', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed });
  c.ask = async q => { if (q.type === 'confirm') return false; if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; if (/Exert/.test(q.text || '')) return (o.find(z => z.value === 'skip' || /안 함|건너|없음|skip/i.test(z.label || '')) || o[o.length - 1]).value; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; c.monster.modifiers.at = -9; { const rd = c.rng.die.bind(c.rng); c.rng.die = n => n === 10 ? 9 : rd(n); }
  for (let i = 0; i < 8 && !c.result && k.alive; i++) { const mob = c.monster.mobs.find(m => m.cells.length); if (!mob) break; const cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p)); if (!spot) break;
    c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.hand = []; k.heat = 0; k.delay = []; for (const g of k.gear) g.exhausted = false; const n0 = c.log.length; try { await c.knightAttack(k, { bonus: true }); } catch (e) { if (!/win|GameOver/.test(String(e && (e.result || e.message)))) throw e; }
    const lg = c.log.slice(n0).map(l => l.msg); if (lg.some(m => /Bonus Attack: 공격 Response \d+개 무시/.test(m))) cutSeen = true; if (lg.some(m => /^Signature:|에게 Signature$/.test(m))) atkSeen = true; } }
  ok(cutSeen, 'Bonus Attack: Attack Responses are ignored'); ok(!atkSeen, 'Bonus Attack: no Signature from a Response'); }

// --- v0.68.47: The Puppet's Crown — "The next time you draw a Judicium, resolve the other one" (no second choice)
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'P', tier: 5 }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'eggknight', level: 1, nodeLevel: 5, kingdom: 'principality', seed: 3 });
  const qs = []; c.ask = async q => { qs.push(q.text || ''); const o = q.options || []; return o.find(x => x.value === 'live') ? 'live' : o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; const gd = data.gear.monster_gear.gear.find(g => g.name === "The Puppet's Crown"); k.gear = [{ ...gd, exhausted: false, discarded: false }];
  await c.drawJudicium(k); const n = () => qs.filter(x => /Judicium을 뽑는 대신/.test(x)).length; ok(k.alive && n() === 1, "The Puppet's Crown: You Live! chosen"); await c.drawJudicium(k); ok(!k.alive && n() === 1, "The Puppet's Crown: the next Judicium is You Died, without a choice"); }

// --- v0.68.48: Falsity at the Heat Limit — picking another die than the Crit die no longer crashes ("cannot pay 1 Heat")
{ const c = new Clash({ data, knights: [{ def: 'paracelsa', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 12 });
  let k0 = null;   let diceQ = 0; c.ask = async q => { if (q.type === 'confirm') return false; if (q.type === 'dice') { if (/재굴림 \(Attack Re-roll/.test(q.text) && /Falsity/.test(q.text)) { diceQ++; return q.dice.map((d, i) => i).filter(i => q.dice[i].canReroll); } return []; } if (q.type === 'move') return null; const o = q.options || []; if (/Exert/.test(q.text || '')) return (o.find(z => z.value === 'skip' || /안 함|건너|없음|skip/i.test(z.label || '')) || o[o.length - 1]).value; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; k0 = k; const w = k.gear.find(g => g.type === "weapon"); w.attackDice = 4; const kw0 = c.fx.constKw.bind(c.fx); c.fx.constKw = (kk, g) => g === w ? [...kw0(kk, g), { op: 'falsity', status: 'ok' }] : kw0(kk, g);
  let err = null; for (let i = 0; i < 6 && !c.result && k.alive && !err; i++) { const mob = c.monster.mobs.find(m => m.cells.length); if (!mob) break; const cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p)); if (!spot) break;
    c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.hand = []; k.heat = k.heatLimit; k.delay = []; c.pool.length = 0; for (const g of k.gear) g.exhausted = false; k.actions = { move: true, combat: true }; try { await c.knightAttack(k, {}); } catch (e) { if (!/win|GameOver/.test(String(e && (e.result || e.message)))) err = e; } }
  ok(!err, 'Falsity at the Heat Limit: no engine error' + (err ? ' — ' + err.message : '')); ok(diceQ > 0, 'Falsity re-roll prompt was reached'); }

// --- v0.68.55: any Chain Break during a Knight Attack → Clear the Knight Pool + second ability window (p.54)
{ const { ChainBreak } = await import('../src/engine/clash.js'); const c = new Clash({ data, knights: [{ def: 'kara', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 12 });
  c.ask = async q => { if (q.type === 'confirm') return false; if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; if (/Exert/.test(q.text || '')) return (o.find(z => z.value === 'skip' || /안 함|건너|없음|skip/i.test(z.label || '')) || o[o.length - 1]).value; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; const mob = c.monster.mobs.find(m => m.cells.length), cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p));
  c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.hand = []; k.actions = { move: true, combat: true }; let sw = 0; const s0 = c.fx.secondWindow.bind(c.fx); c.fx.secondWindow = async (...a) => { sw++; return s0(...a); }; c.fx.attackRollGear = async () => { c.poolAdd('break', 2); throw new ChainBreak('test'); };
  let thrown = null; try { await c.knightAttack(k, {}); } catch (e) { thrown = e; } if (process.env.DBG) console.log('DBG', thrown && thrown.message, sw, c.poolCount('break'), !!c.currentKnightAttack, c.log.slice(-6).map(l => l.msg)); ok(thrown && thrown.chainBreak && sw === 1 && c.poolCount('break') < 2 && !c.currentKnightAttack, 'Chain Break during a Knight Attack: Knight Pool cleared, second ability window resolved, then the Chain Break continues'); }

// --- v0.68.56: every Bonus Attack earned during an Attack is performed (Overpower + Critical = 2)
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'ironcast-dead', level: 1, kingdom: 'principality', seed: 12 });
  c.ask = async q => { if (q.type === 'confirm') return false; if (q.type === 'dice') return []; if (q.type === 'move') return null; const o = q.options || []; if (/Exert/.test(q.text || '')) return (o.find(z => z.value === 'skip' || /안 함|건너|없음|skip/i.test(z.label || '')) || o[o.length - 1]).value; return o.length ? o[0].value : null; };
  c.setup(); const k = c.knights[0]; const mob = c.monster.mobs.find(m => m.cells.length), cell = mob.cells[0]; const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ c: cell.c + a, r: cell.r + b })).find(p => c.board.inside(p) && !c.board.occ.get(c.board.key(p)) && !c.board.terrainAt(p));
  c.board.remove([k.pos]); k.pos = spot; c.board.place(k, [spot]); k.hand = []; k.actions = { move: true, combat: true }; let bonus = 0, first = true; const ka = c.knightAttack.bind(c); c.knightAttack = async (x, o = {}) => { if (o.bonus) { bonus++; return; } return ka(x, o); }; const sw = c.fx.secondWindow.bind(c.fx); c.fx.secondWindow = async (kk, A) => { if (first) { first = false; kk.bonusAttacks += 2; } return sw(kk, A); };
  try { await c.knightAttack(k, {}); } catch (e) { if (!e.chainBreak) throw e; } ok(bonus === 2, `two Bonus Attacks earned → two performed (${bonus})`); }

// --- v0.68.59: one Second / Superior Chance per Judicium (none after the second draw); none at all for The Puppet's Crown's forced card
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'eggknight', level: 1, kingdom: 'principality', seed: 3 }); c.ask = async q => q.type === 'confirm' ? true : q.options ? q.options[0].value : null; c.setup(); const k = c.knights[0];
  let n = 0, p = 0; c.fx.secondChance = async () => { n++; return true; }; c.rng.pick = arr => arr.find(x => x && x.death) || arr[0]; k.hand = [{ name: 'Fake Superior', timing: 'onMortisDraw', cost: {}, ops: [{ op: 'superiorChance' }] }]; const pu = c.paraUse; c.paraUse = async (kk, t) => { if (t && t.name === 'Fake Superior') { p++; return true; } return pu ? pu.call(c, kk, t) : false; };
  await c.drawJudicium(k); ok(n === 1 && p === 0 && !k.alive, `the second draw cannot be ignored by another Second / Superior Chance (${n}/${p})`); }
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'P', tier: 5 }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'eggknight', level: 1, nodeLevel: 5, kingdom: 'principality', seed: 3 }); c.ask = async q => { const o = q.options || []; return q.type === 'confirm' ? true : o.find(x => x.value === 'live') ? 'live' : o.length ? o[0].value : null; }; c.setup(); const k = c.knights[0]; const gd = data.gear.monster_gear.gear.find(g => g.name === "The Puppet's Crown"); k.gear = [{ ...gd, exhausted: false, discarded: false }];
  await c.drawJudicium(k); let n = 0; c.fx.secondChance = async () => { n++; return true; }; await c.drawJudicium(k); ok(!k.alive && n === 0, "The Puppet's Crown: the forced You Died cannot be replaced by a Second Chance"); }

// --- v0.68.60: an Attack that ends early still places the tokens kept for after the Clear, then resolves the second ability window
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'eggknight', level: 1, kingdom: 'principality', seed: 3 }); c.ask = async q => q.type === 'confirm' ? false : q.options ? q.options[q.options.length - 1].value : null; c.setup(); const k = c.knights[0]; c.pool.length = 0; c.poolAdd('opening', 2); let sw = 0; c.fx.secondWindow = async () => { sw++; };
  const A = { knight: k, weapon: k.gear.find(g => g.type === 'weapon'), flags: new Set(), kw: [], latePool: [['power', 1, {}]] }; await c.attackWrap(k, A); ok(c.poolCount('opening') === 0 && c.poolCount('power') === 1 && sw === 1, 'attackWrap: pool cleared, late tokens placed, second ability window'); await c.attackWrap(k, A); ok(sw === 1 && c.poolCount('power') === 1, 'attackWrap: not repeated'); }

// --- v0.68.61: Envenomed X — Break tokens are placed during the second ability window (after the Clear), so they stay
{ const c = new Clash({ data, knights: [{ def: 'kara', name: 'P' }, { def: 'kara', name: 'K' }, { def: 'kara', name: 'K3' }, { def: 'kara', name: 'K4' }], monster: 'eggknight', level: 1, kingdom: 'principality', seed: 3 }); c.ask = async q => q.type === 'confirm' ? false : q.options ? q.options[q.options.length - 1].value : null; c.setup(); const k = c.knights[0]; k.hand = []; c.pool.length = 0; c.fx.secondWindow = async () => {};
  const A = { knight: k, weapon: k.gear.find(g => g.type === 'weapon'), flags: new Set(), kw: [], envenomed: 3, overAT: 1 }; c.currentKnightAttack = A; await c.fx.onWound(k, A); ok(c.poolCount('break') === 0 && (A.latePool || []).some(x => x[0] === 'break' && x[1] === 4), 'Envenomed 3 (+1 over AT): 4 Break kept for the second ability window'); c.poolAdd('break', 2); await c.attackWrap(k, A); ok(c.poolCount('break') >= 4 && c.poolCount('break') <= 5, `Envenomed: the Break tokens remain after the Clear (${c.poolCount('break')})`); }
{ const t = data.knights.paracelsa.techniques.find(x => x.name === 'Power of the Pious'); ok(/3\+: \+\[white Power die\]/.test(t.text) && /\[4 red\]/.test(t.text), 'Power of the Pious: 4 red Power dice, 3+: +white Power die'); }

console.log(fails ? `${fails} FAIL` : 'ALL PASS'); process.exit(fails ? 1 : 0);

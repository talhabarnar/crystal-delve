// Checks every level: size, markers, and that each crystal and the exit can be reached
// (player movement rules + digging, ignoring enemies). Run: node tools/check-levels.js
const LEVELS = require("../levels.js");
const W = 28, H = 16;
let bad = 0;

LEVELS.forEach((lv, li) => {
  const m = lv.map;
  const errs = [];
  if (m.length !== H) errs.push(`rows=${m.length}`);
  m.forEach((r, y) => { if (r.length !== W) errs.push(`row ${y} len ${r.length}`); });
  const find = (c) => { const out = []; m.forEach((r, y) => [...r].forEach((ch, x) => ch === c && out.push([x, y]))); return out; };
  const P = find("P"), O = find("O"), gems = find("$");
  if (P.length !== 1) errs.push(`P count ${P.length}`);
  if (O.length !== 1) errs.push(`O count ${O.length}`);

  const reach = (start, active) => {
    const t = (x, y) => (x < 0 || x >= W || y < 0 || y >= H) ? "@" : m[y][x];
    const lad = (x, y) => t(x, y) === "H" || (active && t(x, y) === "S");
    const solid = (x, y) => "#@".includes(t(x, y));
    const seen = new Set(); const q = [start];
    seen.add(start.join());
    while (q.length) {
      const [x, y, inHole] = q.shift();
      const push = (a, b, h = 0) => { const k = a + "," + b; if (!seen.has(k)) { seen.add(k); q.push([a, b, h]); } };
      const below = t(x, y + 1);
      const supported = y + 1 >= H || "#@".includes(below) || lad(x, y + 1);
      if (!lad(x, y) && t(x, y) !== "-" && !supported) { push(x, y + 1); continue; }
      for (const d of [-1, 1]) {
        if (!solid(x + d, y)) push(x + d, y);
        // dig diagonally and drop into the hole
        if (!inHole && t(x + d, y + 1) === "#" && !solid(x + d, y) && !lad(x + d, y)) push(x + d, y + 1, 1);
        if (inHole && !solid(x + d, y)) push(x + d, y);
      }
      if (lad(x, y) && !solid(x, y - 1)) push(x, y - 1);
      if (!solid(x, y + 1) && (lad(x, y) || t(x, y) === "-" || lad(x, y + 1))) push(x, y + 1);
    }
    return seen;
  };

  if (P.length === 1 && O.length === 1) {
    const s0 = reach([...P[0], 0], false);
    gems.forEach(g => { if (!s0.has(g.join())) errs.push(`crystal ${g} unreachable from start`); });
    // after taking any crystal you must still be able to reach the others and the exit
    gems.forEach(g => {
      const s = reach([...g, 0], false);
      gems.forEach(g2 => { if (!s.has(g2.join())) errs.push(`from crystal ${g} can't reach ${g2}`); });
      const sa = reach([...g, 0], true);
      if (!sa.has(O[0].join())) errs.push(`from crystal ${g} exit unreachable`);
    });
  }
  console.log(`${li + 1}. ${lv.name}: ${gems.length} crystals, ${find("E").length} enemies ${errs.length ? "FAIL" : "ok"}`);
  errs.slice(0, 12).forEach(e => console.log("   - " + e));
  if (errs.length) bad++;
});
process.exit(bad ? 1 : 0);

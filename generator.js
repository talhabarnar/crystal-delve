// Crystal Delve — procedural cave generator for Endless Delve.
// Builds a 28x16 level from a seed and checks that every crystal and the exit can be reached
// (player moves + digging); if not, it tries again with the next sub-seed.

const Generator = (() => {
  const W = 28, H = 16;
  function rng(seed) {
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // ---- reachability (same rules as tools/check-levels.js)
  function reach(m, start, active) {
    const t = (x, y) => (x < 0 || x >= W || y < 0 || y >= H) ? "@" : m[y][x];
    const lad = (x, y) => t(x, y) === "H" || (active && t(x, y) === "S");
    const solid = (x, y) => "#@".includes(t(x, y));
    const seen = new Set([start[0] + "," + start[1]]); const q = [[start[0], start[1], 0]];
    while (q.length) {
      const [x, y, inHole] = q.shift();
      const push = (a, b, h = 0) => { const k = a + "," + b; if (!seen.has(k)) { seen.add(k); q.push([a, b, h]); } };
      const below = t(x, y + 1);
      const supported = y + 1 >= H || "#@".includes(below) || lad(x, y + 1);
      if (!lad(x, y) && t(x, y) !== "-" && !supported) { push(x, y + 1); continue; }
      for (const d of [-1, 1]) {
        if (!solid(x + d, y)) push(x + d, y);
        if (!inHole && t(x + d, y + 1) === "#" && !solid(x + d, y) && !lad(x + d, y)) push(x + d, y + 1, 1);
      }
      if (lad(x, y) && !solid(x, y - 1)) push(x, y - 1);
      if (!solid(x, y + 1) && (lad(x, y) || t(x, y) === "-" || lad(x, y + 1))) push(x, y + 1);
    }
    return seen;
  }
  function solvable(map) {
    const find = (c) => { const o = []; map.forEach((r, y) => [...r].forEach((ch, x) => ch === c && o.push([x, y]))); return o; };
    const P = find("P")[0], O = find("O")[0], gems = find("$");
    if (!P || !O || gems.length < 3) return false;
    const m = map.map((r) => r.replace(/[P$EO]/g, "."));
    const s0 = reach(m, P, false);
    if (!gems.every((g) => s0.has(g.join()))) return false;
    for (const g of gems) {
      const s = reach(m, g, false);
      if (!gems.every((g2) => s.has(g2.join()))) return false;
      if (!reach(m, g, true).has(O.join())) return false;
    }
    return true;
  }

  function build(R, depth) {
    const g = Array.from({ length: H }, () => Array(W).fill("."));
    const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    for (let x = 0; x < W; x++) g[H - 1][x] = "@";
    // floors: three diggable floors above the bedrock
    const f1 = ri(3, 4), f2 = f1 + ri(4, 4) + (R() < 0.4 ? 1 : 0), f3 = Math.min(12, f2 + 4);
    const floors = [f1, f2, f3, H - 1];
    const style = R(); // shapes how chunky / gappy this cave is
    for (const f of floors.slice(0, 3)) {
      for (let x = 0; x < W; x++) g[f][x] = "#";
      // iron plates
      const plates = ri(0, 2 + (depth > 4 ? 1 : 0));
      for (let i = 0; i < plates; i++) { const s = ri(1, W - 7), l = ri(2, 5); for (let x = s; x < s + l; x++) g[f][x] = "@"; }
      // gaps
      const gaps = ri(1, style < 0.5 ? 2 : 3);
      for (let i = 0; i < gaps; i++) {
        const l = ri(2, 4), s = ri(2, W - l - 2);
        for (let x = s; x < s + l; x++) g[f][x] = ".";
        if (R() < 0.65) for (let x = s - 1; x < s + l + 1; x++) if (g[f - 1][x] === ".") g[f - 1][x] = "-";
      }
    }
    // ladders between floors (2-3 per pair, spread out)
    const ladderCols = new Set();
    for (let i = 0; i < 3; i++) {
      const top = floors[i], bottom = floors[i + 1];
      const n = ri(2, 3), used = [];
      for (let k = 0; k < n; k++) {
        let x, tries = 0;
        do { x = ri(1, W - 2); tries++; } while (tries < 40 && used.some((u) => Math.abs(u - x) < 5));
        used.push(x); ladderCols.add(x + "," + i);
        for (let y = top; y < bottom; y++) g[y][x] = "H";
        if (g[bottom][x] === ".") g[bottom][x] = "#";
        if (g[top - 1][x] === "-") g[top - 1][x] = ".";
      }
    }
    // a ladder from the top floor up to the ledge row? (keep the top open)
    // crumbling tiles away from ladders
    const crumbles = ri(1, 3 + Math.min(3, depth >> 1));
    for (let i = 0; i < crumbles; i++) {
      const f = floors[ri(0, 2)], x = ri(2, W - 3);
      if (g[f][x] === "#" && g[f][x - 1] !== "H" && g[f][x + 1] !== "H") g[f][x] = "X";
    }
    // exit: portal on row 1, hidden ladder down through the top floor
    let px = ri(3, W - 4); while (g[f1][px] === "H") px = ri(3, W - 4);
    g[1][px] = "O";
    for (let y = 2; y <= f1; y++) g[y][px] = "S";
    // walk rows
    const walkRows = [f1 - 1, f2 - 1, f3 - 1, H - 2];
    const isStand = (x, y) => g[y][x] === "." && "#@".includes(g[y + 1][x]);
    // player at the bottom
    let ppx = ri(1, W - 2); while (!isStand(ppx, H - 2)) ppx = (ppx + 1) % W;
    g[H - 2][ppx] = "P";
    // crystals
    const want = Math.min(12, 6 + Math.floor(depth / 2) + ri(0, 2));
    const spots = [];
    for (const y of walkRows) for (let x = 0; x < W; x++) if (isStand(x, y) && x !== px && Math.abs(x - ppx) > 1) spots.push([x, y]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === "-" && R() < 0.15) spots.push([x, y, "vine"]);
    const gems = [];
    while (gems.length < want && spots.length) {
      const k = Math.floor(R() * spots.length), [x, y] = spots.splice(k, 1)[0];
      if (gems.some(([a, b]) => b === y && Math.abs(a - x) < 2)) continue;
      gems.push([x, y]);
    }
    // gloomlings on the upper rows, away from the player
    const foes = Math.min(6, 1 + Math.floor((depth + 1) / 2));
    const fspots = [];
    for (const y of walkRows.slice(0, 3)) for (let x = 0; x < W; x++) if (isStand(x, y) && !gems.some(([a, b]) => a === x && b === y)) fspots.push([x, y]);
    const foesAt = [];
    while (foesAt.length < foes && fspots.length) foesAt.push(fspots.splice(Math.floor(R() * fspots.length), 1)[0]);
    // strings (crystals on vines are stored separately so the vine survives)
    const vineGems = [];
    for (const [x, y] of gems) { if (g[y][x] === "-") vineGems.push([x, y]); else g[y][x] = "$"; }
    for (const [x, y] of foesAt) g[y][x] = "E";
    const map = g.map((r) => r.join(""));
    return { map, vineGems };
  }

  const NAMES = ["Echo", "Glint", "Hollow", "Drift", "Ember", "Shard", "Murmur", "Vault", "Seam", "Rift", "Lantern", "Quartz", "Deepwell", "Bramble", "Cinder", "Fathom"];
  function generate(seed, depth) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const R = rng(seed * 7919 + attempt * 104729 + depth);
      const { map, vineGems } = build(R, depth);
      // for checking, vine crystals count as crystals on that tile
      const check = map.map((r, y) => [...r].map((c, x) => vineGems.some(([a, b]) => a === x && b === y) ? "$" : c).join(""));
      const vineCheck = check;
      const ok = (() => {
        const m = vineCheck.map((r, y) => [...r].map((c, x) => vineGems.some(([a, b]) => a === x && b === y) ? "-" : c).join(""));
        const P = find(vineCheck, "P")[0], O = find(vineCheck, "O")[0], gems = find(vineCheck, "$");
        if (!P || !O || gems.length < 4) return false;
        const base = m.map((r) => r.replace(/[P$EO]/g, "."));
        const s0 = reach(base, P, false);
        if (!gems.every((gg) => s0.has(gg.join()))) return false;
        for (const gg of gems) {
          const s = reach(base, gg, false);
          if (!gems.every((g2) => s.has(g2.join()))) return false;
          if (!reach(base, gg, true).has(O.join())) return false;
        }
        return true;
      })();
      if (ok) {
        const name = NAMES[(seed + depth * 3) % NAMES.length] + " " + ["Grotto", "Caverns", "Depths", "Halls", "Pocket", "Galleries"][(seed + depth) % 6];
        return { name, map, vineGems, attempts: attempt + 1 };
      }
    }
    return null;
  }
  function find(map, c) { const o = []; map.forEach((r, y) => [...r].forEach((ch, x) => ch === c && o.push([x, y]))); return o; }
  return { generate, solvable, reach };
})();

if (typeof module !== "undefined") module.exports = Generator;

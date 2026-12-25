# Crystal Delve

**Dig. Climb. Outwit the gloomlings. Bring the light home.**

Crystal Delve is an original dig-and-climb arcade game that runs in any modern browser — no install, no build step, no dependencies.

### ▶ [Play it here](https://talhabarnar.github.io/crystal-delve/)

![Gameplay](docs/gameplay.jpg)

## How to play

You are a miner with a helmet lamp and a heat drill, deep in a cave full of glowing crystals.
Collect **every crystal** on the level. When the last one is taken, a **crystal ladder** appears and the **portal** opens — reach it to clear the level.

Gloomlings roam the caves and will chase you. Touching one costs a life.
Use your drill to blast a hole in the rock next to you: a gloomling that walks into it is stuck for a few seconds, and you can walk right over its head.
When the rock grows back, anything still inside — gloomling or miner — is sealed in.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move / climb | Arrow keys or WASD | ◀ ▲ ▼ ▶ |
| Dig left / right | Z / X (or Q / E) | ⟸ / ⟹ |
| Flare | Space | ✦ |
| Pause | P or Esc | ⏸ |
| Restart level (costs a life) | R | — |
| Sound on / off | M | 🔊 |
| Music on / off | N | 🎵 |
| Change theme (title / pause) | T | 🎨 |

## Modes and progression

- **Main menu** – Continue the campaign, start Endless Delve, pick any unlocked level, choose a theme, buy upgrades, and switch sound and music. It works with the keyboard, the mouse or touch.
- **Endless Delve** – every cave is generated on the spot from a fresh seed, then checked by a solver so it can always be finished. Each depth brings more crystals, more gloomlings and faster ones. Your best depth is saved.
- **Miner level** – earn XP for crystals (more with combos), for trapping and burying gloomlings, and for clearing levels. Your level (up to 50) unlocks higher upgrade tiers.
- **Upgrades** – spend ◆ crystal shards (one per crystal, five per cleared level) on Cooled Drill, Swift Boots, Bright Lamp, Deep Charges (holes stay open longer), Flare Pouch, Combo Keeper, Spare Helmets, Diamond Bit (iron digs like rock) and Crystal Magnet.

## What makes it different

The classic dig-and-trap formula is the starting point. Crystal Delve adds:

- **Dig anywhere, through anything** – dig from the ground, from a ladder or while hanging on a vine. The drill even cuts through iron bedrock: it is slower, heats the drill much more and throws sparks, so use it wisely.
- **Drill heat** – every dig heats your drill. Dig too fast and it overheats, locking you out for a moment. Plan your holes.
- **Flare** – one per level. It stuns every gloomling nearby for a few seconds; stunned gloomlings are harmless.
- **Crystal combos** – grab crystals in quick succession for up to ×5 points.
- **Crumbling rock** – some rock looks solid but has hairline cracks. Step on it and you fall through.
- **Glow-vines** – hang from them and shimmy across gaps, or drop down at any point.
- **Time bonus and extra lives** – clear levels fast for bonus points; every second level gives an extra life.
- **Adventure soundtrack** – an original synthesized score: a title theme and three level themes that switch to a faster “escape” mode once the portal opens, plus jingles for level start, clear, death, game over and victory. A cave reverb ties it all together.
- **A sound for every step** – every footstep (left and right foot, stereo-panned, different on rock, iron and wood), every ladder rung, every hand-over-hand grab on a vine, gloomling footsteps that get louder as they come closer, plus ladder creaks, vine rustles, falling and landing, crumbling rock, the drill, rock that ticks faster and faster before it seals (listen for it when setting a trap), gloomlings getting trapped, escaping, crushed, respawning, snatching and dropping crystals, flares and the portal.
- **Five visual themes** – Crystal Caves (a palette per level), Molten Forge (iron ladders, glowing cracks, embers), Jungle Ruins (mossy stone, drifting spores), Neon Abyss (neon ladders and sparks) and Frost Hollow (icy rock, falling snow). Choose one in the menu, with live preview, or press T in the pause screen.
- **Lighting** – your helmet lamp, the crystals and the portal light up a dark cave; each level has its own palette.

8 hand-made campaign levels, from a gentle start to the five-gloomling *Heart of the Delve*, plus unlimited generated caves in Endless Delve. Progress, miner level, shards and upgrades are saved in your browser.

## Changelog

- **1.3** – Main menu; Endless Delve with generated, solver-checked caves; miner XP and levels; upgrade shop; two more themes (Jungle Ruins, Neon Abyss).
- **1.4** – Graphics upgrade: sharp rendering on high-DPI screens, shaded stone and metal tiles, theme decor on ledges (moss, snow and icicles, magma seams, neon edges, crystal shards), parallax cave layers, light shafts and drifting fog, bloom and vignette, helmet lamp beam, character shadows and gloomling trails. A Graphics High/Low option in the menu; slow devices drop to 1x resolution automatically.
- **1.2** – Drill through iron bedrock; dig from ladders and vines; a sound for every footstep, rung and vine grab (stereo, surface-aware); gloomling footsteps; two new visual themes.
- **1.1** – Full soundtrack and sound effects for every action; hole-closing audio warning; music toggle (N).
- **1.0** – First release: 8 levels, drill heat, flares, combos, crumbling rock, glow-vines, dynamic lighting.

All music and sound effects are generated live with the Web Audio API — there are no audio files, and every melody is an original composition.

## Running locally

Just open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Making levels

Levels live in [`levels.js`](levels.js) as 28 × 16 text grids:

```
.  empty            #  diggable rock       @  bedrock (can't dig)
H  ladder           -  glow-vine           X  crumbling rock
S  crystal ladder (appears when all crystals are collected)
$  crystal          P  player start        E  gloomling
O  exit portal
```

After editing, check that every crystal and the exit can be reached:

```bash
node tools/check-levels.js
```

Tip: `index.html?level=5` starts straight at level 5, and `index.html?endless` starts Endless Delve. The cave generator lives in [`generator.js`](generator.js).

## Originality

All code, artwork, sounds, level designs and names in this project were made from scratch for Crystal Delve. The game is inspired by the general genre of 1980s dig-and-climb arcade games. It does not use any code, graphics, sounds, levels or trademarks from those games.

## License

[MIT](LICENSE) © 2026 Talha Barnar

**Disclaimer:** This software is provided "as is", without warranty of any kind. The author is not responsible for any damage, data loss or other problems that may result from using it. Use it at your own risk.

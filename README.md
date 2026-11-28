# BOUNTY HUNT

[![make.fun entry](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/basecil/make-minecraft-02/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/basecil/make-minecraft-02/reward.svg)](https://make.fun/bounty/make-minecraft-01)

**A voxel bug-bounty run.** The island is a codebase. Every block you mine can
hide a bug worth **$5 to $150** — but every dig costs island integrity, and a
rim collapse takes the bugs inside it with it. Lose the **CRITICAL** and the
contract is over.

Built for the [make.fun](https://make.fun/bounty/make-minecraft-01) Make
Minecraft bounty. Plays offline in a desktop browser; no library, no network
request, no account.

![BOUNTY HUNT — a scan lighting suspect columns in green](screenshots/1-cover.jpg)

## Run it

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

Open <http://localhost:8080> and press **Play**. Everything is static files under
`game/`; it also runs from any plain static file server with the network off.

Hand-in (what the judge runs):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## The loop

1. **Scan** (`Q`, 3 per run) to flag suspect columns around you. Some flagged
   columns hold a bug, some are decoys — every beam is the same green, so the scan
   narrows the search without pointing at the prize.
2. **Dig** a suspect block. A bug pays its tier and stays in the wall as a
   glowing magenta mark:

   | tier | bounty | where |
   | --- | ---: | --- |
   | LOW | $5 | near the surface |
   | MEDIUM | $15 | a few blocks down |
   | HIGH | $40 | deep strata |
   | CRITICAL | $150 | the core, one per island |

3. **Spend carefully.** Each mined block costs one integrity point. Cross a
   threshold and the outer columns break away — and any unclaimed bug in those
   columns is **SKIPPED** forever, named and priced on the hunter board.
4. **Win** by pulling out the CRITICAL core bug, or by reaching the **$250**
   contract target. **Lose** by draining integrity to zero, stepping into the
   void, or letting a collapse take the CRITICAL.
5. **Restart** for a new seed: a new island, a new bug map, no two runs alike.

The hunter board (right) keeps the run's ledger: every found bug with its tier,
depth and payout, every skipped bug marked through in red, and progress toward
the contract.

## Controls

| input | action |
| --- | --- |
| `W A S D` | move |
| mouse | look (click the canvas to capture the pointer) |
| left click | mine the outlined block |
| right click / `F` | place the selected block |
| `1`–`5` / wheel | select a block kind to place |
| `Space` | jump |
| `Q` | scan (also the HUD button) |
| `M` / HUD button | mute |
| `Esc` | pause |

Placing a block never gives integrity back — the contract only goes one way.

## Under the hood

- `game/src/config.js` — terminal palette, block kinds, bug tiers, tuning.
- `game/src/world.js` — seeded codebase island, drill site, `plantBugs()`,
  `collapseEdge()`.
- `game/src/game.js` — run state: `mineBlock()`, `claimBounty()`, `skipBug()`,
  `scanColumns()`, integrity and the hunter board state.
- `game/src/render.js` — custom WebGL2 voxel renderer, dark CRT palette, green
  additive scan beams; magenta is kept for the bug mark.
- `game/src/mesh.js`, `math.js`, `player.js`, `input.js`, `particles.js`,
  `audio.js`, `hud.js`, `shots.js`, `main.js`.
- `game/index.html` — DOM shell, HUD, hunter board, overlays.
- `game/assets/` — the official make.fun ghost mark (`makefun-logo.svg`) and
  icon (`makefun-logo-192.png`), unmodified platform assets used as the game's
  platform identity, plus the same mark as the favicon.

Screenshots are real in-browser renders staged with `?shot=title|play|scan|collapse&seed=N`;
`shots.json` records each scene. The art, sounds and code are original; no
Minecraft names or assets and nothing is borrowed from another entry.

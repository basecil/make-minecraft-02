// BOUNTY HUNT hand-in (Node 22, standard library only).
//
// The game itself is the static `game/` folder beside this file: index.html and
// its ES modules, the official make.fun logo in game/assets/, no library and no
// network request. This program copies `game/` and `screenshots/` into the
// output directory and writes `dossier.json`, the summary the judge reads, with
// make.fun's vendored library. It is deterministic: two runs over unchanged
// files produce byte-identical output.
//
// Play it locally with `node serve.ts` and open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The repository root is the directory this module lives in, whatever the
// caller's working directory happens to be.
const root = fileURLToPath(new URL('.', import.meta.url));
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// A fresh output tree each run keeps the copy honest: nothing stale from an
// earlier hand-in can ride along inside game/ or screenshots/.
mkdirSync(output, { recursive: true });
for (const dir of ['game', 'screenshots']) {
  rmSync(join(output, dir), { recursive: true, force: true });
}

cpSync(join(root, 'game'), join(output, 'game'), { recursive: true });
mkdirSync(join(output, 'screenshots'), { recursive: true });
if (existsSync(join(root, 'screenshots'))) {
  cpSync(join(root, 'screenshots'), join(output, 'screenshots'), { recursive: true });
}

// The scorer's own caps (reference/gate.json). Only text_max_bytes shapes the
// bytes; the rest refuse an entry the scorer would refuse: more than four
// screenshots or one over 256 KiB, more than 993 files under game/ or 48 MiB of
// them in all, or a path under game/ longer than 1000 bytes.
const dossier = buildDossier(output, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

writeFileSync(join(output, 'dossier.json'), dossier);
console.log(`BOUNTY HUNT hand-in written to ${join(output, 'dossier.json')}`);

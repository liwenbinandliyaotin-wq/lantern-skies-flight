// Lantern Skies — Ring Run: hand-in program (Node standard library only).
// The game itself is the static game/ folder beside this file — plain
// HTML/CSS/JS modules, no build step, no network. This program copies
// game/ and screenshots/ to the output directory and writes dossier.json
// with the vendored make.fun library, which is the summary the judge reads.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   MAKEFUN_OUTPUT_DIR=/tmp/flight-out node main.ts
// Play locally with:  node serve.ts   then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps: dossier text budget, at most 4 screenshots of at
// most 256 KiB each, and generous ceilings on the game tree itself.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function preflight(): void {
  // Fail loudly here, where the maker can read it, rather than in the grader.
  const required = ['game/index.html', 'screenshots/1-start.jpg', 'screenshots/2-play.jpg', 'screenshots/3-end.jpg'];
  const missing = required.filter((rel) => !existsSync(join(here, rel)));
  if (missing.length > 0) {
    console.error(`main.ts: entry is incomplete, missing: ${missing.join(', ')}`);
    process.exit(1);
  }
}

function copyEntry(): void {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  const shots = join(here, 'screenshots');
  if (existsSync(shots)) cpSync(shots, join(out, 'screenshots'), { recursive: true });
}

preflight();
copyEntry();
try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  const gameFiles = readdirSync(join(out, 'game'), { recursive: true })
    .filter((name) => String(name).includes('.')).length;
  const shotCount = readdirSync(join(out, 'screenshots')).length;
  console.log(`dossier.json written (${Buffer.byteLength(dossier)} bytes, ${gameFiles} game files, ${shotCount} screenshots)`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}

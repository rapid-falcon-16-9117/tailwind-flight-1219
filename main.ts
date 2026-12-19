// main.ts — hand-in program for the TAILWIND entry.
// Copies game/ and screenshots/ from this repository into the output
// directory (/output in the grader, MAKEFUN_OUTPUT_DIR elsewhere) and
// writes dossier.json using the kit's buildDossier library, unchanged.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fail loudly before copying anything if the entry is incomplete: the gate
// wants game/index.html plus 3-4 screenshots, each at most 256 KiB.
if (!existsSync(join(repoRoot, 'game', 'index.html'))) {
  throw new Error('game/index.html is missing — nothing to hand in');
}
const shots = readdirSync(join(repoRoot, 'screenshots'))
  .filter((name) => /\.(png|jpe?g)$/i.test(name));
if (shots.length < 3 || shots.length > 4) {
  throw new Error(`expected 3-4 screenshots, found ${shots.length}`);
}
for (const shot of shots) {
  const bytes = statSync(join(repoRoot, 'screenshots', shot)).size;
  if (bytes > 256 * 1024) throw new Error(`screenshot ${shot} is ${bytes} bytes, over the 256 KiB cap`);
}

mkdirSync(outDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });

// The dossier text cap the competition sets: 160 KiB of source text,
// with at most 4 screenshots of at most 256 KiB each.
const dossier = buildDossier(repoRoot, {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

console.log(`TAILWIND handed in: game/, screenshots/ and dossier.json (${dossier.length} bytes) -> ${outDir}`);

// Token Radar v4 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// fits the comps model in lib/model.ts, validates it on four held-out schemes
// (leave-one-out, an older-to-newer time split, a purged 5-fold and one fold per
// category held out whole), writes the ranked board to /output/board.json, writes
// the comps to /output/dashboard/comps.js so the dashboard refits the same model
// in the browser, and copies this repository's dashboard/ and screenshots/ to
// /output. Last, it writes /output/dossier.json, the summary the judge reads,
// with the vendored make.fun library. The dashboard is a static page, no
// framework and no network: dashboard/index.html, dashboard/app.css and
// dashboard/app.js read /output/data.js, which this program writes from the
// same board, so the page and board.json can never disagree — and app.js
// refits the trimmed OLS from comps.js at load and replays every row from
// the coefficients it fitted itself.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, compsScript, dataScript, integrityFromBoard, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the dossier's bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);

// Integrity: recompute the strip from the board.json file just written and refuse to
// continue when it disagrees with the model's own numbers — the cover strip is the
// file's account of the snapshot, not a second computation of it.
const written = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as { rows: { slug: string; implied_value_usd: number }[] };
const strip = integrityFromBoard(written.rows, snapshot);
const stripKeys = ['total_protocols', 'ranked', 'watchlist_covered', 'watchlist_size', 'live', 'excluded', 'total_implied_usd', 'median_implied_usd'] as const;
for (const k of stripKeys) {
  if (strip[k] !== radar.integrity[k]) {
    process.stderr.write(`token radar: integrity strip mismatch on ${k}: board.json says ${strip[k]}, the model says ${radar.integrity[k]}\n`);
    process.exit(1);
  }
}
radar.integrity = strip;
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
// The browser refit: the comps as dashboard/comps.js, written from the snapshot
// this run read, so the page fits the same comps main.ts fitted. It goes into
// /output/dashboard/ before the dossier is built, so the judge reads it too.
writeFileSync(join(out, 'dashboard', 'comps.js'), compsScript(snapshot));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3 or 4, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const v = radar.validation;
const ov = radar.odds_validation;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside, ${radar.excluded_size} excluded with reasons)\n` +
    `token radar: fit on ${radar.fit.comps_n} comps (trimmed ${radar.fit.trimmed_n}, retained ${radar.fit.retained_n}): log10(mcap) = ${radar.fit.intercept.toFixed(3)} + ${radar.fit.tvl_slope.toFixed(3)} * log10(tvl); held-out median error LOO x${v.loo.median_factor}, time-split x${v.time_split.median_factor}, purged x${v.purged.median_factor}, category-held-out x${v.category_held_out.median_factor}\n` +
    `token radar: odds P(live-token) on ${ov.n} protocols (${ov.live_n} live): 5-fold AUC ${ov.auc}, Brier ${ov.brier} vs ${ov.brier_baseline} constant; verdicts FARM ${radar.verdict_counts.FARM}, THIN ${radar.verdict_counts.THIN}, WATCH ${radar.verdict_counts.WATCH}, SKIP ${radar.verdict_counts.SKIP}\n` +
    `token radar: browser refit: ${radar.fit.comps_n} comps embedded in dashboard/comps.js; the page fits them itself at load\n` +
    `token radar: integrity from board.json: ${strip.total_protocols} protocols = ${strip.ranked} ranked (${strip.watchlist_covered}/${strip.watchlist_size} watchlist) + ${strip.live} live + ${strip.excluded} excluded; total implied $${strip.total_implied_usd}, median $${strip.median_implied_usd}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length + 1} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);

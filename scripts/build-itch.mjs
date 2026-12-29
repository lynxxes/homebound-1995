#!/usr/bin/env node
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const CUE_SHEET_PATH = path.join(ROOT, 'src', 'data', 'audio_cue_sheet.json');
const SMT_MAPS_PATH = path.join(ROOT, 'src', 'data', 'smt_maps.ts');
const SMT_ENGINE_PATH = path.join(ROOT, 'src', 'engine', 'SmtDungeonEngine.ts');
const SMT_DIALOGUE_PATH = path.join(ROOT, 'src', 'ui', 'SmtDialogueOverlay.ts');
const COLD_OPEN_PATH = path.join(ROOT, 'src', 'ui', 'ColdOpenIntro.ts');
const BESTIARY_PATH = path.join(ROOT, 'src', 'data', 'bestiary.json');
const VN_ROOMS_PATH = path.join(ROOT, 'src', 'data', 'vn_rooms.ts');
const SIGNAL_MAP_PATH = path.join(ROOT, 'src', 'engine', 'SignalMap.ts');
const ZIP_OUTPUT_PATH = path.join(ROOT, 'homebound-itch.zip');

const MAX_FILES_WARN = 1000;
const MAX_MB_WARN = 450;

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Extract every VN background (`scene_*.jpg`), map (`map_*.jpg`), portrait
 * (`portrait_*.png`), and Zone 1 monster cutout (`enemy_*.png`, `boss_*.png`)
 * referenced in the SMT/VN source files, verify each file exists non-empty in
 * `dist/assets/vn/`, AND verify HTTP 200 serving over a local ephemeral server.
 */
async function verifyVnAssetsHttp200() {
  console.log('\n[4/5] Verifying all VN backgrounds, portraits, monsters, and Signal Map in dist/assets/vn/ (HTTP 200)...');

  const sources = [
    fs.readFileSync(SMT_MAPS_PATH, 'utf-8'),
    fs.readFileSync(SMT_ENGINE_PATH, 'utf-8'),
    fs.readFileSync(SMT_DIALOGUE_PATH, 'utf-8'),
    fs.readFileSync(COLD_OPEN_PATH, 'utf-8'),
    fs.readFileSync(BESTIARY_PATH, 'utf-8'),
    fs.readFileSync(VN_ROOMS_PATH, 'utf-8'),
    fs.readFileSync(SIGNAL_MAP_PATH, 'utf-8'),
  ].join('\n');

  const referenced = new Set();
  const re = /['"`](?:assets\/vn\/|vn\/)?((?:scene|map|portrait|enemy|boss)_[a-z0-9_]+\.(?:jpg|png))['"`]/g;
  let m;
  while ((m = re.exec(sources)) !== null) {
    referenced.add(m[1]);
  }

  const expectedList = [...referenced].sort();
  if (expectedList.length === 0) {
    throw new Error('No VN assets discovered in SMT / VN source files!');
  }

  // Confirm no hardcoded leading `/assets/vn/` paths exist in source files
  if (/['"`]\/assets\/vn\//.test(sources)) {
    throw new Error('Hardcoded leading `/assets/vn/` path detected! Must use `${import.meta.env.BASE_URL}assets/vn/...`.');
  }

  // Spin up ephemeral static server over dist/ to verify real HTTP 200 status for every VN asset
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0].replace(/^\/+/, '');
    const filePath = path.join(DIST_DIR, decodeURIComponent(cleanUrl));
    if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.jpg' ? 'image/jpeg' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const failures = [];
  try {
    for (const filename of expectedList) {
      const diskPath = path.join(DIST_DIR, 'assets', 'vn', filename);
      if (!fs.existsSync(diskPath) || fs.statSync(diskPath).size === 0) {
        failures.push(`${filename} (missing or empty on disk)`);
        continue;
      }
      const res = await fetch(`http://127.0.0.1:${port}/assets/vn/${encodeURIComponent(filename)}`);
      if (res.status !== 200) {
        failures.push(`${filename} (HTTP ${res.status})`);
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        const isPng = filename.endsWith('.png') && buf[0] === 0x89 && buf[1] === 0x50;
        const isJpg = filename.endsWith('.jpg') && buf[0] === 0xff && buf[1] === 0xd8;
        if (!isPng && !isJpg) {
          failures.push(`${filename} (corrupt image header)`);
        }
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  if (failures.length > 0) {
    console.error('  [ERROR] VN asset verification failed:');
    for (const f of failures) console.error(`    - ${f}`);
    process.exit(1);
  }

  console.log(`  Verified ${expectedList.length}/${expectedList.length} VN assets present in dist/assets/vn/ with HTTP 200 & valid PNG/JPG headers:`);
  console.log(`    Portraits : ${expectedList.filter((f) => f.startsWith('portrait_')).join(', ')}`);
  console.log(`    Map       : ${expectedList.filter((f) => f.startsWith('map_')).join(', ')}`);
  console.log(`    Scenes    : ${expectedList.filter((f) => f.startsWith('scene_')).length} rooms verified.`);
}

async function main() {
  console.log('=== HOMEBOUND (1995) — Production Build & itch.io Packager ===\n');

  // 1. Run TypeScript typecheck + Vite production build
  console.log('[1/5] Running TypeScript check & Vite build...');
  execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });

  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ directory was not created by vite build.');
  }

  // Verify dist/index.html uses relative URLs (no leading /assets/ paths)
  const distIndexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(distIndexPath)) {
    throw new Error('dist/index.html is missing.');
  }
  const indexHtml = fs.readFileSync(distIndexPath, 'utf-8');
  if (/(src|href)=["']\/assets\//.test(indexHtml)) {
    throw new Error('dist/index.html contains hardcoded root-relative /assets/ URLs! Ensure base: "./" in vite.config.ts.');
  }

  // 2. Compute total dist/ file count and size in MB
  console.log('\n[2/5] Auditing dist/ file count and bundle size...');
  const distFiles = walkFiles(DIST_DIR);
  const totalBytes = distFiles.reduce((sum, filePath) => sum + fs.statSync(filePath).size, 0);
  const totalMb = totalBytes / (1024 * 1024);

  console.log(`  dist/ file count : ${distFiles.length} files (itch.io limit warning: ${MAX_FILES_WARN})`);
  console.log(`  dist/ total size : ${totalMb.toFixed(2)} MB (itch.io limit warning: ${MAX_MB_WARN} MB)`);

  if (distFiles.length > MAX_FILES_WARN) {
    console.warn(`  [WARNING] dist/ exceeds ${MAX_FILES_WARN} files (${distFiles.length}). itch.io recommends <= 1,000 files per HTML5 zip.`);
  }
  if (totalMb > MAX_MB_WARN) {
    console.warn(`  [WARNING] dist/ exceeds ${MAX_MB_WARN} MB (${totalMb.toFixed(2)} MB). itch.io HTML5 limit is 500 MB.`);
  }

  // 3. Verify every filename in src/data/audio_cue_sheet.json exists in dist/assets/music/
  console.log('\n[3/5] Verifying Disc 1 audio tracks in dist/assets/music/...');
  const cueSheet = JSON.parse(fs.readFileSync(CUE_SHEET_PATH, 'utf-8'));
  const tracks = Array.isArray(cueSheet.tracks) ? cueSheet.tracks : [];
  const distMusicDir = path.join(DIST_DIR, 'assets', 'music');

  const missingTracks = [];
  for (const track of tracks) {
    const expectedPath = path.join(distMusicDir, track.filename);
    if (!fs.existsSync(expectedPath) || fs.statSync(expectedPath).size === 0) {
      missingTracks.push(track.filename);
    }
  }

  if (missingTracks.length > 0) {
    console.error('  [ERROR] Missing or empty soundtrack files in dist/assets/music/:');
    for (const fn of missingTracks) {
      console.error(`    - ${fn}`);
    }
    process.exit(1);
  }
  console.log(`  Verified ${tracks.length}/${tracks.length} soundtrack files present & non-empty in dist/assets/music/.`);

  // 4. Verify all referenced VN backgrounds, portraits, and Signal Map return HTTP 200 in dist/assets/vn/
  await verifyVnAssetsHttp200();

  // 5. Package dist/ into homebound-itch.zip with index.html at zip root (no nested dist/ folder)
  console.log('\n[5/5] Packaging dist/ -> homebound-itch.zip (index.html at zip root)...');
  if (fs.existsSync(ZIP_OUTPUT_PATH)) {
    fs.unlinkSync(ZIP_OUTPUT_PATH);
  }

  try {
    execFileSync('zip', ['-r', '-q', ZIP_OUTPUT_PATH, '.'], { cwd: DIST_DIR, stdio: 'inherit' });
  } catch {
    const pyScript = [
      'import os, sys, zipfile',
      'dist_dir, out_zip = sys.argv[1], sys.argv[2]',
      'with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:',
      '    for root, _, files in os.walk(dist_dir):',
      '        for fn in files:',
      '            full = os.path.join(root, fn)',
      '            arc = os.path.relpath(full, dist_dir)',
      '            zf.write(full, arc)',
    ].join('\n');
    execFileSync('python3', ['-c', pyScript, DIST_DIR, ZIP_OUTPUT_PATH], { stdio: 'inherit' });
  }

  const zipSizeMb = fs.statSync(ZIP_OUTPUT_PATH).size / (1024 * 1024);
  console.log(`  Created: ${path.basename(ZIP_OUTPUT_PATH)} (${zipSizeMb.toFixed(2)} MB)`);
  console.log('\n✓ itch.io & GitHub Pages production package ready!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

#!/usr/bin/env node
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const CUE_SHEET_PATH = path.join(ROOT, 'src', 'data', 'audio_cue_sheet.json');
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

function main() {
  console.log('=== HOMEBOUND (1995) — Production Build & itch.io Packager ===\n');

  // 1. Run TypeScript typecheck + Vite production build
  console.log('[1/4] Running TypeScript check & Vite build...');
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
  console.log('\n[2/4] Auditing dist/ file count and bundle size...');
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
  console.log('\n[3/4] Verifying Disc 1 audio tracks in dist/assets/music/...');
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

  // 4. Package dist/ into homebound-itch.zip with index.html at zip root (no nested dist/ folder)
  console.log('\n[4/4] Packaging dist/ -> homebound-itch.zip (index.html at zip root)...');
  if (fs.existsSync(ZIP_OUTPUT_PATH)) {
    fs.unlinkSync(ZIP_OUTPUT_PATH);
  }

  try {
    execFileSync('zip', ['-r', '-q', ZIP_OUTPUT_PATH, '.'], { cwd: DIST_DIR, stdio: 'inherit' });
  } catch {
    // Fallback to Python stdlib zipfile if `zip` binary is unavailable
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

main();

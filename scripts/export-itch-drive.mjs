#!/usr/bin/env node
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Target Google Drive parent folder ("Homebound - Master RPG Script/")
const DRIVE_PROJECT_FOLDER_ID =
  process.env.HOMEBOUND_DRIVE_FOLDER_ID || '1O7kNaOul6O3fHTd7F3UF0bHnmtuhb2Vo';
const EXPORT_FOLDER_NAME = 'Itch_Release_Kit';

function runGdriveJson(args) {
  const out = execFileSync('gdrive', [...args, '--json'], {
    cwd: ROOT,
    encoding: 'utf-8',
    maxBuffer: 20 * 1024 * 1024,
  });
  return JSON.parse(out);
}

function runGdriveMutate(args) {
  const out = execFileSync('gdrive', args, {
    cwd: ROOT,
    encoding: 'utf-8',
    maxBuffer: 20 * 1024 * 1024,
  });
  const trimmed = out.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      return { raw: trimmed, id: parsed?.id || parsed?.file?.id || null };
    } catch {
      // fall through to regex parsing
    }
  }
  const idMatch = trimmed.match(/ID:\s*([A-Za-z0-9_-]{10,})/i);
  return { raw: trimmed, id: idMatch ? idMatch[1] : null };
}

function listFolderEntries(folderId) {
  const parsed = runGdriveJson(['readonly', 'ls', folderId, '--max', '100']);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.files)) return parsed.files;
  if (Array.isArray(parsed?.items)) return parsed.items;
  return [];
}

function findOrCreateExportFolder() {
  const entries = listFolderEntries(DRIVE_PROJECT_FOLDER_ID);
  const existing = entries.find(
    (e) =>
      e.name === EXPORT_FOLDER_NAME &&
      (e.mimeType === 'application/vnd.google-apps.folder' || e.type === 'folder')
  );
  if (existing?.id) {
    console.log(`  Using existing Drive folder: ${EXPORT_FOLDER_NAME} (${existing.id})`);
    return existing.id;
  }

  console.log(`  Creating Drive folder: ${EXPORT_FOLDER_NAME}...`);
  const created = runGdriveMutate([
    'mutate',
    'mkdir',
    EXPORT_FOLDER_NAME,
    '--parent',
    DRIVE_PROJECT_FOLDER_ID,
  ]);
  if (!created.id) {
    throw new Error(`Failed to parse Drive folder ID from output: ${created.raw}`);
  }
  console.log(`  Created Drive folder: ${EXPORT_FOLDER_NAME} (${created.id})`);
  return created.id;
}

function uploadOrUpdate(folderId, existingFiles, localFilePath, mimeType) {
  const filename = path.basename(localFilePath);
  if (!fs.existsSync(localFilePath)) {
    throw new Error(`Missing local export file: ${localFilePath}`);
  }
  const sizeMb = (fs.statSync(localFilePath).size / (1024 * 1024)).toFixed(2);
  const existing = existingFiles.find((f) => f.name === filename);

  if (existing?.id) {
    console.log(`  Updating ${filename} (${sizeMb} MB) in-place...`);
    const args = ['mutate', 'update', existing.id, localFilePath];
    if (mimeType) args.push('--mime-type', mimeType);
    runGdriveMutate(args);
    return {
      name: filename,
      id: existing.id,
      url: `https://drive.google.com/file/d/${existing.id}/view`,
      action: 'updated',
    };
  }

  console.log(`  Uploading ${filename} (${sizeMb} MB)...`);
  const args = ['mutate', 'upload', localFilePath, '--parent', folderId];
  if (mimeType) args.push('--mime-type', mimeType);
  const res = runGdriveMutate(args);
  if (!res.id) {
    // Re-list folder to resolve ID if CLI omitted it in stdout
    const refreshed = listFolderEntries(folderId).find((f) => f.name === filename);
    if (refreshed?.id) {
      return {
        name: filename,
        id: refreshed.id,
        url: `https://drive.google.com/file/d/${refreshed.id}/view`,
        action: 'uploaded',
      };
    }
    throw new Error(`Upload succeeded without file ID for ${filename}: ${res.raw}`);
  }
  return {
    name: filename,
    id: res.id,
    url: `https://drive.google.com/file/d/${res.id}/view`,
    action: 'uploaded',
  };
}

function main() {
  const skipBuild = process.argv.includes('--skip-build');
  console.log('=== HOMEBOUND (1995) — itch.io Build & Google Drive Export ===\n');

  if (!skipBuild) {
    console.log('[1/3] Building verified itch.io package...');
    execSync('npm run build:itch', { cwd: ROOT, stdio: 'inherit' });
  } else {
    console.log('[1/3] Skipping rebuild (--skip-build).');
  }

  console.log('\n[2/3] Locating Google Drive release folder...');
  const exportFolderId = findOrCreateExportFolder();
  const existingFiles = listFolderEntries(exportFolderId);

  console.log('\n[3/3] Syncing itch.io release files to Google Drive...');
  const filesToSync = [
    {
      path: path.join(ROOT, 'homebound-itch.zip'),
      mimeType: 'application/zip',
    },
    {
      path: path.join(ROOT, 'itch_export', 'itch_cover_630x500.png'),
      mimeType: 'image/png',
    },
    {
      path: path.join(ROOT, 'itch_export', 'itch_banner_960x300.png'),
      mimeType: 'image/png',
    },
    {
      path: path.join(ROOT, 'itch_export', 'itch_icon_512x512.png'),
      mimeType: 'image/png',
    },
    {
      path: path.join(ROOT, 'itch_export', 'ITCH_UPLOAD_GUIDE.md'),
      mimeType: 'text/markdown',
    },
  ];

  const synced = [];
  for (const item of filesToSync) {
    synced.push(uploadOrUpdate(exportFolderId, existingFiles, item.path, item.mimeType));
  }

  const folderUrl = `https://drive.google.com/drive/folders/${exportFolderId}`;
  console.log('\n✓ All itch.io release files synced to Google Drive!');
  console.log(`  Folder: ${folderUrl}`);
  for (const f of synced) {
    console.log(`  - [${f.action.toUpperCase()}] ${f.name} -> ${f.url}`);
  }
}

main();

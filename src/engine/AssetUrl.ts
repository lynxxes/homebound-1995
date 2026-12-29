/**
 * Relative asset URL resolver compatible with:
 *  - Local Vite dev/preview (`http://localhost:5173/`)
 *  - itch.io HTML5 iframe hosting (`https://html-classic.itch.zone/html/<id>/index.html`)
 *  - GitHub Pages subpath hosting (`https://<user>.github.io/<repo>/`)
 *
 * Uses Vite's `import.meta.env.BASE_URL` (`'./'` in production), never hardcoding
 * root-relative `/assets/...` paths.
 */
function getNormalizedBase(): string {
  const base = import.meta.env.BASE_URL || './';
  return base.endsWith('/') ? base : `${base}/`;
}

export function resolveAssetUrl(relativePath: string): string {
  const normalizedBase = getNormalizedBase();
  const trimmed = relativePath.replace(/^(\.\/|\/)+/, '');
  const withAssetsPrefix = trimmed.startsWith('assets/') ? trimmed : `assets/${trimmed}`;
  return `${normalizedBase}${withAssetsPrefix}`;
}

/**
 * Resolve a VN scene, map, or transparent PNG portrait strictly via
 * `${import.meta.env.BASE_URL}assets/vn/<exact_filename>`.
 */
export function resolveVnAssetUrl(filenameOrPath: string): string {
  const normalizedBase = getNormalizedBase();
  const cleanFile = filenameOrPath
    .replace(/^(\.\/|\/)+/, '')
    .replace(/^assets\/vn\//, '');
  return `${normalizedBase}assets/vn/${cleanFile}`;
}

/**
 * Resolve a root-level static file (such as `sw.js` or `manifest.webmanifest`)
 * relative to `import.meta.env.BASE_URL`.
 */
export function resolveBaseUrl(relativeFile: string): string {
  const normalizedBase = getNormalizedBase();
  const trimmed = relativeFile.replace(/^(\.\/|\/)+/, '');
  return `${normalizedBase}${trimmed}`;
}

/**
 * Resolve an audio track file inside `audioBaseDir` (e.g., `assets/music/`)
 * with strict `encodeURIComponent(filename)` escaping so spaces, parentheses,
 * apostrophes, `#`, and exclamation marks load reliably on every host.
 */
export function resolveEncodedAudioUrl(audioBaseDir: string, filename: string): string {
  const cleanDir = audioBaseDir.replace(/^(\.\/|\/)+/, '');
  const normalizedDir = cleanDir.endsWith('/') ? cleanDir : `${cleanDir}/`;
  const encodedFilename = encodeURIComponent(filename);
  return resolveAssetUrl(`${normalizedDir}${encodedFilename}`);
}

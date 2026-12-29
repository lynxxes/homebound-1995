/**
 * Relative asset URL resolver compatible with:
 *  - Local Vite dev/preview (`http://localhost:5173/`)
 *  - itch.io HTML5 iframe hosting (`https://html-classic.itch.zone/html/<id>/index.html`)
 *  - GitHub Pages subpath hosting (`https://<user>.github.io/<repo>/`)
 *
 * Uses Vite's `import.meta.env.BASE_URL` (`'./'` in production) resolved against
 * `document.baseURI`, never hardcoding root-relative `/assets/...` paths.
 */
export function resolveAssetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const trimmed = relativePath.replace(/^(\.\/|\/)+/, '');
  const withAssetsPrefix = trimmed.startsWith('assets/') ? trimmed : `assets/${trimmed}`;

  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(`${normalizedBase}${withAssetsPrefix}`, document.baseURI).toString();
  }
  return `${normalizedBase}${withAssetsPrefix}`;
}

/**
 * Resolve a root-level static file (such as `sw.js` or `manifest.webmanifest`)
 * relative to `import.meta.env.BASE_URL` and `document.baseURI`.
 */
export function resolveBaseUrl(relativeFile: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const trimmed = relativeFile.replace(/^(\.\/|\/)+/, '');

  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(`${normalizedBase}${trimmed}`, document.baseURI).toString();
  }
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

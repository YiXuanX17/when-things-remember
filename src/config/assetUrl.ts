/**
 * Build a runtime asset URL that works from a GitHub Pages project subpath
 * as well as the local root preview. Vite injects BASE_URL from `base`.
 */
export function assetUrl(relativePath: string): string {
  return `${import.meta.env.BASE_URL}${relativePath.replace(/^\/+/, '')}`;
}

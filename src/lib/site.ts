/** URLs and match patterns for the Repertoire site, built from the origin baked in at build time. */

export function siteOrigin(site: string): string {
  return new URL(site).origin
}

/** The catalog page that takes the photo, e.g. https://repertoire.pedroboudoux.com/catalog. */
export function catalogUrl(site: string): string {
  return `${siteOrigin(site)}/catalog`
}

/**
 * A match pattern covering the whole site, for the content script and the host permission.
 *
 * Match patterns cannot carry a port, and Firefox quietly registers nothing for one that tries
 * (`http://localhost:5274/*` matches nothing at all). A host pattern covers every port on that
 * host, so the port is dropped here: fine for the real site, and it lets a local test site run on
 * whatever port it likes.
 */
export function siteMatchPattern(site: string): string {
  const url = new URL(site)
  return `${url.protocol}//${url.hostname}/*`
}

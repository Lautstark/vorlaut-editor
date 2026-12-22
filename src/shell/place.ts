/* Where somebody is, as the part of the address after the `#`.
 *
 *     #/<sammlung-id>/<page-id>
 *     #/<sammlung-id>              a Sammlung whose editor has no pages to name
 *
 * Reading and writing only. What the browser's history does with one is
 * shell/history.svelte.ts's, and why it looks like this is adr/0029: a hash
 * because GitHub Pages answers a real path with 404 on a reload, ids because a
 * rename must not break an entry, and flat because pages are a graph.
 *
 * What the second half names is not known here. It is a string an editor
 * supplied and will be handed back - core/editor.ts's `place`.
 */
export interface Place {
  collection: string;
  /** Absent where the editor names no pages. */
  page?: string;
}

/** Encoded, because an id is only ours when we minted it: one that arrived in
 *  a file is whatever that file said, a slash included. */
export function writePlace(at: Place): string {
  const parts = at.page ? [at.collection, at.page] : [at.collection];
  return `#/${parts.map(encodeURIComponent).join("/")}`;
}

/** Null for anything this did not write: an empty hash, somebody's anchor, a
 *  mistyped escape. Null is answered with the Sammlung that is open. */
export function readPlace(hash: string): Place | null {
  if (!hash.startsWith("#/")) return null;
  let parts: string[];
  try {
    parts = hash.slice(2).split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  const [collection, page] = parts;
  if (!collection || parts.length > 2) return null;
  return page ? { collection, page } : { collection };
}

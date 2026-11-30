/* Bytes as base64 and back, for the places binary has to live inside JSON: a
 * Sicherung's pictures (data/backup.ts) and a MetaTalk vocabulary's recordings
 * (data/metatalk.ts). No data: prefix - neither knows or needs the mime. */

export const toBase64 = (bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): string => {
  // In chunks: String.fromCharCode(...) on a large picture overflows the
  // argument list, and does it at whatever size the browser decides.
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let at = 0; at < view.length; at += 0x8000) {
    binary += String.fromCharCode(...view.subarray(at, at + 0x8000));
  }
  return btoa(binary);
};

export const fromBase64 = (data: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
  return bytes;
};

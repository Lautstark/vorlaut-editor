/* symbolInto()'s two promises about an image it was handed: a different symbol
 * empties it at once, and a withdrawn request touches it no further than that.
 *
 * shell/pieces/Picture.svelte asks for a picture every time its symbol or its
 * element changes, and the answer is a store read away - so two requests on
 * one image can resolve in either order. The component aborts the older one;
 * this is the half that has to honour it. Without it the late answer either
 * draws the earlier symbol under the later one's name, or fires an `error`
 * the component reads as the *later* symbol being missing.
 *
 * And the element is a seat on the grid, not a button: the <img> that drew
 * one page's picture is the one asked for the next page's. Until a request
 * started by emptying it, every cell showed the previous page's picture under
 * the new page's word for as long as the read took - a second and more on a
 * board of METACOM references. e2e/editor_app.spec.ts holds that on a real
 * board and a real folder; this holds the line that does it.
 *
 * Asked through a reference the store does not hold, because node has no
 * object URLs to put a found picture on: a miss is exactly an `error` event
 * and a removed `src`. The image is a stand-in with the members symbolInto()
 * touches; the real one is an <img> in a browser, which the e2e suite has.
 */

import { describe, expect, it, vi } from "vitest";
import { symbolInto } from "../../src/backend/local.js";

const ASKED = "not-in-the-store.png";

/** The parts of an <img> symbolInto() reaches for, each one recorded -
 *  showing `symbol`, from the blob it was given for it. */
function standIn(symbol: string) {
  return {
    dataset: { blobUrl: "blob:earlier", symbol } as Record<string, string>,
    removeAttribute: vi.fn(),
    dispatchEvent: vi.fn(),
  };
}

describe("symbolInto and its signal", () => {
  it("says a miss on the image when nobody withdrew the request", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const image = standIn(ASKED);
    await symbolInto(image, ASKED);
    expect(image.removeAttribute).toHaveBeenCalledWith("src");
    expect(image.dispatchEvent).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith("blob:earlier");
  });

  it("leaves the image alone once a request for what it shows is withdrawn", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const image = standIn(ASKED);
    const run = new AbortController();
    const asked = symbolInto(image, ASKED, run.signal);
    // Withdrawn while the store is still being read - the newer request that
    // replaced it owns the image from here, and the blob on it with it.
    run.abort();
    await asked;
    expect(image.removeAttribute).not.toHaveBeenCalled();
    expect(image.dispatchEvent).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
    expect(image.dataset.blobUrl).toBe("blob:earlier");
  });

  it("empties the image before reading anything, where the symbol is another", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const image = standIn("the-last-page.png");
    const run = new AbortController();
    const asked = symbolInto(image, ASKED, run.signal);
    // Synchronously, in the call: nothing of the last page's picture is left
    // for the read to be slow behind.
    expect(image.removeAttribute).toHaveBeenCalledWith("src");
    expect(revoke).toHaveBeenCalledWith("blob:earlier");
    expect(image.dataset.blobUrl).toBeUndefined();
    expect(image.dataset.symbol).toBe(ASKED);
    // And a withdrawal after that adds nothing: no miss said for a request
    // nobody wants the answer to.
    run.abort();
    await asked;
    expect(image.removeAttribute).toHaveBeenCalledTimes(1);
    expect(image.dispatchEvent).not.toHaveBeenCalled();
  });
});

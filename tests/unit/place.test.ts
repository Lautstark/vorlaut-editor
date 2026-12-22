/* The address: what is written after the `#`, and what is made of one that
 * came from somewhere else. The half that needs a browser - entries, sheets,
 * the queue - is e2e/history.spec.ts. */

import { describe, expect, it } from "vitest";
import { readPlace, writePlace } from "../../src/shell/place.js";

describe("the address", () => {
  it("names a Sammlung and a page, by id", () => {
    expect(writePlace({ collection: "a-1", page: "b-2" })).toBe("#/a-1/b-2");
    expect(readPlace("#/a-1/b-2")).toEqual({ collection: "a-1", page: "b-2" });
  });

  it("names a Sammlung alone where the editor has no pages to name", () => {
    expect(writePlace({ collection: "a-1" })).toBe("#/a-1");
    expect(writePlace({ collection: "a-1", page: "" })).toBe("#/a-1");
    expect(readPlace("#/a-1")).toEqual({ collection: "a-1" });
    expect(readPlace("#/a-1/")).toEqual({ collection: "a-1" });
  });

  it("carries an id out of somebody else's file, whatever is in it", () => {
    const odd = { collection: "x/y #1", page: "boards/food 100%.obf" };
    expect(writePlace(odd).split("/")).toHaveLength(3);
    expect(readPlace(writePlace(odd))).toEqual(odd);
  });

  it.each(["", "#", "#/", "#//b", "#impressum", "#a-1/b-2", "#/%E0%A4%A", "#/a/b/c"])(
    "makes nothing of %j", (hash) => { expect(readPlace(hash)).toBeNull(); });
});

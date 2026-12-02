/* A folder that moved on while this page was writing to it.
 *
 * On 2026-12-02 the editor's write of a layout opened its swap file at 23:47:33
 * and the close did not run until minutes later. Another programme had written
 * the same layout at 23:50:33, and the late close put the 23:47 text over it.
 * sicherung's `writeAll(..., { over })` now reads each file again just before
 * the commit (tested there); what is asked here is the editor's half:
 *
 *   * pushKind hands it the stamps its listing saw, and hands back what it
 *     refused;
 *   * a layout write whose mirror was refused answers as a conflict, from the
 *     folder, so the save says "Nicht gespeichert" instead of "gespeichert" -
 *     and the browser's copy keeps the edit, which "Meinen Stand behalten"
 *     writes out again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiyLayout, Layout } from "../../src/core/types.js";
import { diy } from "../../src/editor-diy/editor.js";

const ablage = vi.hoisted(() => ({
  listed: [] as { id: string; updatedAt: number }[],
  written: [] as { records: { id: string }[]; over: ReadonlyMap<string, number> | undefined }[],
  refuse: new Set<string>(),
}));

/* What the second half's stand-in pushKind answers for layouts. */
const moved = { layouts: [] as string[] };

vi.mock("@lautstark/sicherung/ablage", () => ({
  Ablage: class {
    static supported = true;
    status = { kind: "idle", folder: "Lautstark" };
    async list() { return ablage.listed; }
    async writeAll(_kind: string, records: { id: string }[], options: { over?: ReadonlyMap<string, number> } = {}) {
      ablage.written.push({ records, over: options.over });
      const moved = records.filter((one) => ablage.refuse.has(one.id));
      return { written: records.length - moved.length, missed: [], moved };
    }
    async remove() { return this.status; }
  },
}));

describe("pushKind", () => {
  beforeEach(() => {
    ablage.listed = [];
    ablage.written = [];
    ablage.refuse.clear();
  });

  it("writes only over the stamps its listing saw", async () => {
    const { pushKind } = await import("../../src/data/folder.js");
    ablage.listed = [{ id: "a", updatedAt: 10 }, { id: "b", updatedAt: 20 }];
    await pushKind("layouts", [{ id: "a", updatedAt: 11 }, { id: "b", updatedAt: 20 }, { id: "c", updatedAt: 1 }]);
    expect(ablage.written).toHaveLength(1);
    expect(ablage.written[0]!.records.map((one) => one.id)).toEqual(["a", "c"]);
    expect([...ablage.written[0]!.over!]).toEqual([["a", 10], ["b", 20]]);
  });

  it("hands back the ids the folder had moved on from", async () => {
    const { pushKind } = await import("../../src/data/folder.js");
    ablage.listed = [{ id: "a", updatedAt: 10 }];
    ablage.refuse.add("a");
    expect(await pushKind("layouts", [{ id: "a", updatedAt: 11 }, { id: "c", updatedAt: 1 }]))
      .toEqual(["a"]);
  });
});

describe("a layout write whose mirror was refused", () => {
  const board = (name: string): Layout => {
    const made = diy.blank() as DiyLayout;
    made.sets[0]!.name = name;
    return made;
  };

  type Store = typeof import("../../src/data/store.js");
  let store: Store;

  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("../../src/data/folder.js", () => ({
      isStore: () => true,
      isStale: () => false,
      adopted: async () => true,
      readKind: async () => [],
      pushKind: async (kind: string) => (kind === "layouts" ? moved.layouts : []),
      adopt: async () => ({ adopted: true }),
    }));
    if (store) await store.close();
    await new Promise((done) => {
      const gone = indexedDB.deleteDatabase("vorlaut");
      gone.onsuccess = gone.onerror = gone.onblocked = done;
    });
    moved.layouts = [];
    store = await import("../../src/data/store.js");
  });

  it("answers as a conflict from the folder, and keeps the edit in the browser", async () => {
    const first = await store.writeLayout(board("Kitchen"), null);
    expect(first.conflict).toBe(false);
    moved.layouts = ["whatever was refused"];

    const second = await store.writeLayout(board("Garden"), first.version ?? null);
    expect(second).toEqual({ conflict: true, from: "folder" });
    expect((await store.readLayout()).layout).toEqual(board("Garden"));
  });

  it("goes out again once the folder takes it", async () => {
    const first = await store.writeLayout(board("Kitchen"), null);
    moved.layouts = ["refused once"];
    await store.writeLayout(board("Garden"), first.version ?? null);
    moved.layouts = [];
    const held = await store.readLayout();
    const again = await store.writeLayout(board("Garden"), held.version);
    expect(again.conflict).toBe(false);
  });
});

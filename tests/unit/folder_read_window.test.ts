/* The window adr/0027 opened, and what holds it shut.
 *
 * The page is drawn from the browser's copy before the folder is read, so a
 * read of the folder is now something that happens *under* a page somebody may
 * already be using. Three things make that safe, and each is asked here:
 *
 *   * a folder holding what this browser holds writes nothing - which is the
 *     start a person makes on the machine they last worked on, and the reason
 *     the page is not drawn twice on it;
 *   * a folder that could not be read leaves the copy alone, rather than
 *     replacing a library with sicherung's "I do not know";
 *   * every write into the two stores a read replaces waits for it, by name -
 *     and after a read that did replace them, waits for good, because what is
 *     on screen was drawn from the copy before and the page is about to reload.
 *
 * The folder is a mock of data/folder.ts whose read can be held open, so that
 * a write can be made while it is in flight.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiyLayout, Layout } from "../../src/core/types.js";
import { diy } from "../../src/editor-diy/editor.js";

const folder = vi.hoisted(() => ({
  records: { sammlungen: [], layouts: [] } as Record<string, unknown[]>,
  stale: false,
  held: Promise.resolve(),
}));

vi.mock("../../src/data/folder.js", () => ({
  isStore: () => true,
  isStale: () => folder.stale,
  adopted: async () => true,
  readKind: async (kind: string) => {
    await folder.held;
    return folder.stale ? [] : structuredClone(folder.records[kind]);
  },
  pushKind: async () => [],
  adopt: async () => ({ adopted: true }),
}));

type Store = typeof import("../../src/data/store.js");
let store: Store;

/* A blank the editor would make, so that it is already in the shape a step
   would bring it to: a bare one is brought forward by the read, and then the
   folder never holds "the same" as the copy. */
const board = (name: string): Layout => {
  const made = diy.blank() as DiyLayout;
  made.sets[0]!.name = name;
  return made;
};

/** Everything in one store, straight off the disk. */
function raw(name: string): Promise<{ id: string; [field: string]: unknown }[]> {
  return new Promise((done, fail) => {
    const asked = indexedDB.open("vorlaut");
    asked.onerror = () => fail(asked.error);
    asked.onsuccess = () => {
      const db = asked.result;
      const got = db.transaction(name).objectStore(name).getAll();
      got.onsuccess = () => { db.close(); done(got.result); };
      got.onerror = () => fail(got.error);
    };
  });
}

/** The folder, made to hold exactly what this browser holds now. */
async function inStep(): Promise<void> {
  folder.records = { sammlungen: await raw("collections"), layouts: await raw("layouts") };
}

/** A read that does not finish until `release` is called. */
function holdTheRead(): () => void {
  let release = () => {};
  folder.held = new Promise<void>((done) => { release = done; });
  return release;
}

const settled = (promise: Promise<unknown>) => {
  const state = { done: false };
  void promise.then(() => { state.done = true; });
  return state;
};

const ticks = () => new Promise((done) => setTimeout(done, 30));

beforeEach(async () => {
  if (store) await store.close();
  await new Promise((done) => {
    const gone = indexedDB.deleteDatabase("vorlaut");
    gone.onsuccess = gone.onerror = gone.onblocked = done;
  });
  vi.resetModules();
  folder.stale = false;
  folder.held = Promise.resolve();
  store = await import("../../src/data/store.js");
  await store.writeLayout(board("Kitchen"), null);
  await inStep();
});

it("a folder holding what this browser holds is read, and nothing is written", async () => {
  const { onChanged } = await import("../../src/data/changed.js");
  let heard = 0;
  const stop = onChanged(() => { heard++; });
  expect(await store.pullFromFolder()).toBe(false);
  stop();
  // touched() is a standing backup scheduled; a start that changed nothing
  // must not file one.
  expect(heard).toBe(0);
});

it("a folder holding something else replaces the copy", async () => {
  (folder.records["sammlungen"]![0] as { name: string }).name = "Garden";
  expect(await store.pullFromFolder()).toBe(true);
  expect((await raw("collections")).map((one) => one["name"])).toEqual(["Garden"]);
});

it("a folder that could not be read leaves the copy alone", async () => {
  folder.stale = true;
  expect(await store.pullFromFolder()).toBe(false);
  expect(await raw("collections")).toHaveLength(1);
  expect(await raw("layouts")).toHaveLength(1);
});

it("after a read that replaced the copy, a write is held for good", async () => {
  (folder.records["sammlungen"]![0] as { name: string }).name = "Garden";
  expect(await store.pullFromFolder()).toBe(true);
  const write = settled(store.writeLayout(board("Late"), null));
  await ticks();
  expect(write.done).toBe(false);
});

describe("every write into what a read replaces waits for it", () => {
  const id = async () => (await raw("collections"))[0]!.id;
  const writers: Record<string, () => Promise<unknown>> = {
    writeLayout: () => store.writeLayout(board("Edited"), null),
    createCollection: () => store.createCollection("New", board("New")),
    renameCollection: async () => store.renameCollection(await id(), "Renamed"),
    deleteCollection: async () => store.deleteCollection(await id()),
    useCollection: async () => store.useCollection(await id()),
    replaceCollections: () => store.replaceCollections([{ name: "Restored", layout: board("R") }], null),
    wipeEverything: () => store.wipeEverything(),
  };

  for (const [name, write] of Object.entries(writers)) {
    it(name, async () => {
      const release = holdTheRead();
      const read = store.pullFromFolder();
      const written = settled(write());
      await ticks();
      expect(written.done).toBe(false);
      release();
      expect(await read).toBe(false);
      await ticks();
      expect(written.done).toBe(true);
    });
  }
});

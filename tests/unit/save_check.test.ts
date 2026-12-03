/* The check after a save holds the file against what went out, not against
 * what is on screen by the time the write comes back.
 *
 * On 2026-12-03 Bente's Sammlung (4.65 MB of layout text) kept raising
 * ui.conflict_mismatch while it was being edited, and every one of those saves
 * had landed. writeLayout() serialises the layout and then awaits the folder
 * mirror; a keystroke during that await changed state.layout, and saveOnce()
 * compared the file with the changed layout. The stand-in below does what
 * writeLayout() does - text first, then a wait - and the test types into the
 * wait.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Layout } from "../../src/core/types.js";

const backend = vi.hoisted(() => ({
  called: 0,
  sent: [] as string[],
  /** Held before the text is taken, the way writeLayout() awaits `reading`. */
  before: null as Promise<void> | null,
  /** Held after it, the way writeLayout() awaits the folder mirror. */
  hold: null as Promise<void> | null,
  /** What the store hands back, given the text it wrote. */
  answer: (text: string): unknown => JSON.parse(text),
}));

const said = vi.hoisted(() => [] as string[]);

vi.mock("../../src/backend/index.js", () => ({
  loadLayout: async () => ({ layout: { sets: [] }, version: "v0" }),
  async saveLayout(layout: Layout) {
    backend.called += 1;
    if (backend.before) await backend.before;
    const text = JSON.stringify(layout);
    backend.sent.push(text);
    if (backend.hold) await backend.hold;
    return { conflict: false, saved: backend.answer(text), version: `v${backend.sent.length}` };
  },
}));
vi.mock("../../src/shell/dom.js", () => ({
  status: (text: string) => { said.push(text); },
  statusRests: (text: string) => { said.push(text); },
}));
vi.mock("../../src/core/texts.js", () => ({ t: (key: string) => key }));
vi.mock("../../src/shell/voices.svelte.js", () => ({ paintCollectionLanguage() {} }));
vi.mock("../../src/core/editor.js", () => ({
  FIRST_TARGET: "diy",
  editorFor: () => ({ blank: () => ({ sets: [] }) }),
  showEditorFor() {},
}));

function layout(label: string): Layout {
  return { sets: [{ name: "Essen", keys: [{ label }] }] } as unknown as Layout;
}

describe("the check after a save", () => {
  beforeEach(() => {
    vi.resetModules();
    backend.called = 0;
    backend.sent = [];
    backend.before = null;
    backend.hold = null;
    backend.answer = (text) => JSON.parse(text);
    said.length = 0;
  });

  it("is not a mismatch when the layout was edited while the write was out", async () => {
    const { state } = await import("../../src/core/state.js");
    const { conflict } = await import("../../src/shell/conflict.svelte.js");
    const { load, save, saveNow } = await import("../../src/core/save.js");
    await load();
    state.layout = layout("Apfel");

    let release!: () => void;
    backend.hold = new Promise((resolve) => { release = resolve; });
    const first = save();
    await vi.waitFor(() => expect(backend.sent).toHaveLength(1));
    // The keystroke lands between serialise and the answer.
    (state.layout as unknown as { sets: { keys: { label: string }[] }[] }).sets[0]!.keys[0]!.label = "Apfelsaft";
    release();
    await first;

    expect(conflict.shown).toBe(false);
    expect(said).not.toContain("ui.saved_wrong");
    // The edit has not been written yet, so it is still owed...
    expect(said.at(-1)).not.toBe("ui.saved");
    backend.hold = null;
    await saveNow();
    // ...and the next save writes it.
    expect(backend.sent).toHaveLength(2);
    expect(JSON.parse(backend.sent[1]!).sets[0].keys[0].label).toBe("Apfelsaft");
    expect(said.at(-1)).toBe("ui.saved");
  });

  it("writes the layout as it was when the write began", async () => {
    const { state } = await import("../../src/core/state.js");
    const { load, save } = await import("../../src/core/save.js");
    await load();
    state.layout = layout("Apfel");
    let release!: () => void;
    backend.before = new Promise((resolve) => { release = resolve; });
    const first = save();
    await vi.waitFor(() => expect(backend.called).toBe(1));
    // Before the store gets round to serialising it.
    (state.layout as unknown as { sets: { keys: { label: string }[] }[] }).sets[0]!.keys[0]!.label = "Birne";
    release();
    await first;
    expect(JSON.parse(backend.sent[0]!).sets[0].keys[0].label).toBe("Apfel");
  });

  it("still says so when the file holds something other than what went out", async () => {
    const { state } = await import("../../src/core/state.js");
    const { conflict } = await import("../../src/shell/conflict.svelte.js");
    const { load, save } = await import("../../src/core/save.js");
    await load();
    state.layout = layout("Apfel");
    backend.answer = () => layout("Banane");
    await save();
    expect(conflict.shown).toBe(true);
    expect(conflict.text).toBe("ui.conflict_mismatch");
    expect(said.at(-1)).toBe("ui.saved_wrong");
  });
});

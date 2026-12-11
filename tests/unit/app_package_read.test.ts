import { describe, expect, it } from "vitest";
import { buildAppPackage, packageBytes, type PackageInput } from "../../src/data/app_package.js";
import { isAppPackage, readAppPackage } from "../../src/data/app_package_read.js";
import { exportObz } from "../../src/data/obf.js";
import { readZip } from "../../src/data/zip.js";
import type { AppButton, AppLayout, AppPage, DiyLayout } from "../../src/core/types.js";

/* A vorlaut-App file, out and back in.
 *
 * The writer is tested on its own in app_package.test.ts. What this pins is
 * that the two meet: whatever the editor can write for a tablet, it can read
 * again as the Sammlung it came from - minus the three things the package
 * never held, which are asserted as losses rather than left unmentioned.
 */

function png(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(33));
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set(new TextEncoder().encode("IHDR"), 12);
  view.setUint32(16, 512);
  view.setUint32(20, 512);
  return bytes;
}

const key = (over: Partial<AppButton>): AppButton => ({
  id: "k", row: 0, col: 1, label: "", vocalization: "", symbol: "",
  wordClass: "", act: { kind: "append" }, ...over,
});

const page = (over: Partial<AppPage>): AppPage => ({ id: "p", name: "", buttons: [], ...over });

const tablet = (over: Partial<AppLayout> = {}): AppLayout => ({
  target: "app",
  language: "de",
  voice: "azure:de-DE-KatjaNeural",
  symbolSource: "arasaac",
  grid: { rows: 2, columns: 4 },
  firstColumn: [
    key({ id: "f1", row: 0, col: 0, label: "ich", wordClass: "pronoun" }),
    key({ id: "f2", row: 1, col: 0, label: "Start", act: { kind: "home" } }),
  ],
  firstColumnGap: true,
  wordColor: "border",
  holdTimeMs: 400,
  releaseTimeMs: 800,
  home: "p-food",
  pages: [
    page({
      id: "p-start", name: "Start",
      buttons: [
        key({ id: "k1", col: 1, label: "Apfel", vocalization: "einen Apfel",
              wordClass: "noun", symbol: "arasaac-2462.png" }),
        key({ id: "k2", col: 2, label: "ich will", wordClass: "verb",
              act: { kind: "goto", page: "p-food", alsoAppend: true } }),
        key({ id: "k3", col: 3, label: "Aua", act: { kind: "speak" } }),
        key({ id: "k4", row: 1, col: 1, label: "Sprich", act: { kind: "sayBar" } }),
        key({ id: "k5", row: 1, col: 2, label: "Weg", act: { kind: "clear" } }),
        key({ id: "k6", row: 1, col: 3, label: "Undo", act: { kind: "backspace" } }),
      ],
    }),
    page({
      id: "p-food", name: "Essen",
      buttons: [key({ id: "e1", row: 1, col: 3, label: "More", symbol: "arasaac-2462.png",
                      negated: true })],
    }),
  ],
  ...over,
});

const input = (layout: AppLayout): PackageInput => ({
  collection: { id: "1f0a5c2e-0000-4000-8000-000000000001", name: "Zuhause",
                updatedAt: Date.UTC(2026, 11, 11) },
  layout,
  images: new Map([
    ["arasaac-2462.png", { key: "aaaa1111", bytes: png(), width: 512, height: 512 }],
    ["!arasaac-2462.png", { key: "bbbb2222", bytes: png(), width: 512, height: 512 }],
  ]),
  sounds: new Map(),
  voice: layout.voice ?? "",
});

async function roundTrip(layout: AppLayout) {
  const members = await readZip(await packageBytes(buildAppPackage(input(layout))));
  expect(isAppPackage(members)).toBe(true);
  return readAppPackage(members);
}

/** A button as the reader can be held to it: no id, and a goto by page name. */
const shown = (button: AppButton, names: Map<string, string>) => {
  const { id: _id, act, ...rest } = button;
  return { ...rest, act: act.kind === "goto" ? { ...act, page: names.get(act.page) } : act };
};

describe("a vorlaut-App file read back in", () => {
  it("comes back as the Raster Sammlung it was written from", async () => {
    const original = tablet();
    const read = await roundTrip(original);
    const { layout } = read;

    expect(read.name).toBe("Zuhause");
    expect(layout.target).toBe("app");
    expect(layout.grid).toEqual({ rows: 2, columns: 4 });
    expect(layout.pages.map((one) => one.name)).toEqual(["Start", "Essen"]);
    expect(layout.pages.find((one) => one.id === layout.home)?.name).toBe("Essen");

    const before = new Map(original.pages.map((one) => [one.id, one.name]));
    const after = new Map(layout.pages.map((one) => [one.id, one.name]));
    const plain = (buttons: AppButton[], names: Map<string, string>) =>
      buttons.map((one) => shown(one, names)).map((one) => ({ ...one, symbol: "", negated: undefined }));
    expect(plain(layout.pages[0]!.buttons, after)).toEqual(plain(original.pages[0]!.buttons, before));
    expect(plain(layout.firstColumn ?? [], after)).toEqual(plain(original.firstColumn!, before));
  });

  it("keeps what the Sammlung was set to", async () => {
    const { layout } = await roundTrip(tablet());
    expect(layout).toMatchObject({
      language: "de", voice: "azure:de-DE-KatjaNeural", symbolSource: "arasaac",
      firstColumnGap: true, wordColor: "border", holdTimeMs: 400, releaseTimeMs: 800,
    });
  });

  it("gives a Piper voice its prefix back as well", async () => {
    const { layout } = await roundTrip(tablet({ voice: "piper:de_DE-thorsten-medium" }));
    expect(layout.voice).toBe("piper:de_DE-thorsten-medium");
  });

  it("reads a filled word class as a filled one", async () => {
    const { layout } = await roundTrip(tablet({ wordColor: "fill" }));
    expect(layout.wordColor).toBe("fill");
    expect(layout.pages[0]!.buttons[0]!.wordClass).toBe("noun");
  });

  it("keeps column one on each page when the pages differ there", async () => {
    const original = tablet({ firstColumn: undefined });
    original.pages[0]!.buttons.push(key({ id: "own", col: 0, label: "own one" }));
    const { layout } = await roundTrip(original);
    expect(layout.firstColumn).toBeUndefined();
    expect(layout.pages[0]!.buttons.some((one) => one.col === 0 && one.label === "own one")).toBe(true);
  });

  /* The three losses, written down where a change that fixed one of them
   * would have to say so. */
  it("brings every picture back as one of the family's own, the cross drawn in", async () => {
    const read = await roundTrip(tablet());
    const apfel = read.layout.pages[0]!.buttons.find((one) => one.label === "Apfel")!;
    const more = read.layout.pages[1]!.buttons.find((one) => one.label === "More")!;
    expect(apfel.symbol).toBe("aaaa1111.png");
    expect(more.symbol).toBe("bbbb2222.png");
    expect(more.negated).toBeUndefined();
    expect(read.pictures.map((one) => one.name).sort()).toEqual(["aaaa1111.png", "bbbb2222.png"]);
  });

  it("mints fresh ids, because an import is a copy", async () => {
    const { layout } = await roundTrip(tablet());
    expect(layout.pages.map((one) => one.id)).not.toContain("p-start");
    expect(layout.pages[0]!.buttons.map((one) => one.id)).not.toContain("k1");
  });
});

describe("telling the two kinds of .obz apart", () => {
  it("does not take a DIY-Talker's .obz for a vorlaut-App file", async () => {
    const diy: DiyLayout = {
      language: "de",
      sets: [{ name: "Essen", slots: [{ text: "Hunger", symbol: "" }, { text: "", symbol: "" },
              { text: "", symbol: "" }, { text: "", symbol: "" }, { text: "", symbol: "" }] }],
    };
    expect(isAppPackage(await readZip(await exportObz(diy)))).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { readZip, ZipUnreadable, zipBytes, type ZipMember } from "../../src/data/zip.js";
import {
  emptyColorAt, MetaTalkRefused, OWN_HOME, PACKAGE_INFO, readVocabulary,
  talkerPicName, vocabularyFileName,
  writePagePackage, writeVocabulary, pagePackageFileName,
} from "../../src/data/metatalk.js";
import type { AppButton, AppLayout } from "../../src/core/types.js";
import { shapeOf } from "../../src/core/types.js";
import { TARGETS } from "../../src/core/targets.js";
import { bringForward } from "../../src/data/upgrade.js";
import { buildAppPackage, packageBytes } from "../../src/data/app_package.js";

/* MetaTalk vocabularies in and out.
 *
 * The promise data/metatalk.ts makes is narrow and the tests are about it: a
 * vocabulary read and written back is the vocabulary it was, and an edit
 * changes the keys it is about and nothing else. A lexicon key rebuilt from
 * the four things a button knows would still speak - and would have lost its
 * grammar popup, which nobody would notice until the talker was in use.
 *
 * The fixture is written here rather than kept as a file: a real vocabulary is
 * somebody's board drawn in METACOM, and neither belongs in this repository.
 * It is small and it has one of each thing - a lexicon key, a key with text of
 * its own, a link, a speak-and-go link, a key with its own picture and
 * recording, an empty key in a colour, a link in a colour of its own, and a
 * page shorter than the grid.
 */

const VOCAB = "AAAAAAAA-0000-4000-8000-000000000001";
const FAV = "FAV00000-0000-4000-8000-000000000000";
const MAIN = "MAIN0000-0000-4000-8000-000000000000";
const FOOD = "F00D0000-0000-4000-8000-000000000000";
const SHORT = "5H0R7000-0000-4000-8000-000000000000";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const CAF = new Uint8Array([0x63, 0x61, 0x66, 0x66, 9, 9]);

const lexicon = (id: string, word: string, type: string, picName: string) => ({
  actionType: { rawValue: 1 }, colorType: { rawValue: 0 }, displayText: word,
  hasCustomImage: false, hasCustomText: false, id, isAudioOn: false, isKeyOn: true,
  lang: { rawValue: 0 }, picName, term: word.toUpperCase(),
  termWithForm: `${type}::${word.toUpperCase()}##BASE`, wordForm: "BASE", wordType: type,
});
const own = (id: string, label: string, over: Record<string, unknown> = {}) => ({
  wordType: "NONE", hasCustomText: true, target: "@", customWordAndSpeechForms: [[label]],
  displayText: label, picName: "@", customSpeechText: label, actionType: { rawValue: 1 },
  term: "", colorType: { rawValue: 0 }, id, customDisplayText: label, isAudioOn: false,
  termWithForm: "FUNC::M_EMPTY", hasCustomImage: false, isKeyOn: true, ...over,
});
const empty = (id: string, color?: string) => ({
  wordType: "FUNC", hasCustomText: false, target: "@", displayText: "@", picName: "@",
  actionType: { rawValue: 0 }, termWithForm: "@", id, isKeyOn: true,
  ...(color ? { customColorString: color } : {}),
});
const link = (id: string, label: string, target: string, speak = false) =>
  own(id, label, { actionType: { rawValue: speak ? 4 : 3 }, target, colorType: { rawValue: 10 } });

/** Twenty-four keys, row-major over the six columns right of the favourites. */
const full = (keys: Record<number, object>) =>
  Array.from({ length: 24 }, (_, at) => keys[at] ?? empty(`E-${at}`));

const mainKeys = full({
  0: lexicon("K-BANANE", "Banane", "N", "banane"),
  1: own("K-SAFT", "Saft", { customSpeechText: "einen Saft" }),
  2: link("K-ESSEN", "Essen", "Essen"),
  3: link("K-ICH", "ich", "Kurz", true),
  4: own("K-ICON", "Bild", { hasCustomImage: true, isAudioOn: true, picName: "M_empty" }),
  5: empty("E-BLUE", "D9E9FDFF"),
  6: link("K-GONE", "Weg", "Unterhaltung"),
  7: { ...link("K-RED", "Schnell", "Kurz"), colorType: { rawValue: 0 }, customColorString: "E83020FF" },
});

/** A key as the export writes it back untouched: colorType 10 leaves as the
 *  link cyan spelled out, because MetaTalk Pro SE draws 10 as a white key. */
const asWritten = <T extends { colorType?: { rawValue: number }; customColorString?: string; picName?: string }>(key: T) => {
  let out: T = key;
  if (key.colorType?.rawValue === 10) {
    out = { ...out, colorType: { rawValue: 0 }, customColorString: key.customColorString ?? "D9FFFFFF" };
  }
  // ...and METACOM's "FB" as the talker spells it, "fb".
  if (key.picName?.endsWith("FB")) out = { ...out, picName: key.picName.replace(/FB$/, "fb") };
  return out;
};
const mainOut = mainKeys.map(asWritten);

const pages = {
  [FAV]: { name: "_Favorites", keys: [
    lexicon("F-OKAY", "okay", "EXTRA_LW", "okay"),
    { ...link("F-HOME", "Home", "_MAIN"), colorType: { rawValue: 5 }, picName: "m_home" },
    empty("F-E2"), empty("F-E3"),
  ] },
  [MAIN]: { name: "_MAIN", keys: mainKeys },
  [FOOD]: { name: "Essen", keys: full({
    0: lexicon("K-APFEL", "Apfel", "N", "apfel"),
    // METACOM's coloured variants: one as the talker spells it, one as an
    // export before 2026-12-03 wrote it, in the folder's spelling.
    10: lexicon("K-DAIST", "da", "EXTRA_LW", "daistfb"),
    11: lexicon("K-TRAURIG", "traurig", "ADJ", "traurigFB"),
  }) },
  [SHORT]: { name: "Kurz", keys: [lexicon("K-GEHEN", "gehen", "V", "gehen")] },
};

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function fixtureMembers(): ZipMember[] {
  const dir = `Package/Vocab_${VOCAB}/`;
  return [
    { name: PACKAGE_INFO, data: encode({
      packageVersion: "4.0", packageType: "vocab",
      vocabInfo: { format: "4x7", lang: "de", id: VOCAB, baseVocabID: "BASE", version: "4.0",
                   template: "keyGrid", name: "Probe.4x7" },
    }) },
    { name: `${dir}Vocab.json`, data: encode({ pageInfoArray: Object.entries(pages).map(
      ([id, { name }]) => ({ pageType: "page", id, lang: "de", name, template: "keyGrid", version: "4.0" })) }) },
    ...Object.entries(pages).map(([id, { keys }]) => ({
      name: `${dir}Page_${id}/Page.json`, data: encode({ keyArray: keys }) })),
    { name: `${dir}Page_${MAIN}/KP_K-ICON.png`, data: PNG, deflate: false },
    { name: `${dir}Page_${MAIN}/KA_K-ICON.caf`, data: CAF, deflate: false },
  ];
}

const fixture = async () => readZip(await zipBytes(fixtureMembers()));

/** Read, then held the way the store holds a layout: as JSON. */
async function read() {
  const vocabulary = readVocabulary(await fixture());
  const pictures = new Map(vocabulary.pictures.map((one) => [one.name, one.bytes]));
  return {
    ...vocabulary,
    layout: JSON.parse(JSON.stringify(vocabulary.layout)) as AppLayout,
    pictureBytes: async (reference: string) => pictures.get(reference) ?? null,
  };
}

/** Written, zipped and unzipped again, as JSON documents and bytes by name. */
async function written(layout: AppLayout, pictureBytes: (r: string) => Promise<Uint8Array<ArrayBuffer> | null>) {
  const out = await writeVocabulary(layout, "Probe.4x7", pictureBytes);
  const members = await readZip(await zipBytes(out.members));
  const json = (name: string) => JSON.parse(new TextDecoder().decode(members.get(name)!));
  const page = (id: string) => json(`Package/Vocab_${VOCAB}/Page_${id}/Page.json`).keyArray;
  return { out, members, json, page };
}

const buttonOn = (layout: AppLayout, page: string, label: string): AppButton =>
  layout.pages.find((one) => one.id === page)!.buttons.find((one) => one.label === label)!;

describe("reading a vocabulary", () => {
  it("is a tablet Sammlung of the vocabulary's own grid", async () => {
    const { layout, name } = await read();
    expect(name).toBe("Probe.4x7");
    expect(layout.grid).toEqual({ rows: 4, columns: 7 });
    expect(layout.pages.map((page) => page.name)).toEqual(["_MAIN", "Essen", "Kurz"]);
    expect(layout.home).toBe(MAIN);
    expect(layout.symbolSource).toBe("metacom");
  });

  it("puts the favourites in the column that stays", async () => {
    const { layout } = await read();
    expect(layout.firstColumn!.map((one) => [one.label, one.row, one.col]))
      .toEqual([["okay", 0, 0], ["Home", 1, 0]]);
    expect(layout.firstColumn![1]!.act).toEqual({ kind: "goto", page: MAIN });
    // The start key in its blue, under the house the talker draws itself.
    expect(layout.firstColumn![1]!.keyColor).toBe("#5ba2d3");
    expect(layout.firstColumn![1]!.symbol).toBe(OWN_HOME);
  });

  it("reads each kind of key as the button it is", async () => {
    const { layout } = await read();
    const main = layout.pages[0]!;
    expect(main.buttons.map((one) => one.label)).toEqual(["Banane", "Saft", "Essen", "ich", "Bild", "Weg", "Schnell"]);

    const banane = buttonOn(layout, MAIN, "Banane");
    expect(banane).toMatchObject({ row: 0, col: 1, symbol: "metacom:banane", wordClass: "noun",
                                   act: { kind: "append" } });
    expect(buttonOn(layout, MAIN, "Saft").vocalization).toBe("einen Saft");
    expect(buttonOn(layout, MAIN, "Essen").act).toEqual({ kind: "goto", page: FOOD });
    expect(buttonOn(layout, MAIN, "ich").act).toEqual({ kind: "goto", page: SHORT, alsoAppend: true });
    expect(buttonOn(layout, MAIN, "Bild").symbol).toBe("KP_K-ICON.png");
    // A link to a page this vocabulary does not hold has nowhere to point.
    expect(buttonOn(layout, MAIN, "Weg").act).toEqual({ kind: "append" });
  });

  it("reads a key's colour: its own where it has one, MetaTalk's where it names one", async () => {
    const { layout } = await read();
    expect(buttonOn(layout, MAIN, "Schnell").keyColor).toBe("#e83020");
    expect(buttonOn(layout, MAIN, "Essen").keyColor).toBe("#d9ffff");
    // A plain key has no colour at all, not an empty one.
    expect("keyColor" in buttonOn(layout, MAIN, "Banane")).toBe(false);
  });

  it("knows the colour of an empty cell, which no button stands for", async () => {
    const { layout } = await read();
    const main = layout.pages[0]!;
    expect(emptyColorAt(main, layout.metatalk!.favorites, layout.grid, 0, 6)).toBe("#d9e9fd");
    expect(emptyColorAt(main, layout.metatalk!.favorites, layout.grid, 3, 6)).toBe("");
    expect(emptyColorAt(main, layout.metatalk!.favorites, layout.grid, 3, 0)).toBe("");
  });

  it("brings its own pictures and keeps its recordings", async () => {
    const { layout, pictures } = await read();
    expect(pictures).toEqual([{ name: "KP_K-ICON.png", bytes: PNG }]);
    expect(Object.keys(layout.metatalk!.recordings)).toEqual(["KA_K-ICON.caf"]);
  });

  it("makes no button of an empty key", async () => {
    const { layout } = await read();
    expect(layout.pages[0]!.buttons).toHaveLength(7);
    expect(layout.pages[0]!.metatalk!.rest.map((one) => one.index)).toContain(5);
  });
});

describe("writing it back", () => {
  it("is the vocabulary it was read from, when nothing was edited", async () => {
    const { layout, pictureBytes } = await read();
    const { members, out } = await written(layout, pictureBytes);
    const original = await fixture();
    expect(out.missing).toBe(0);
    expect([...members.keys()].sort()).toEqual([...original.keys()].sort());
    for (const [name, bytes] of original) {
      const back = members.get(name)!;
      if (name.endsWith(".json")) {
        const read = JSON.parse(new TextDecoder().decode(bytes));
        if (read.keyArray) read.keyArray = read.keyArray.map(asWritten);
        expect(JSON.parse(new TextDecoder().decode(back)), name).toEqual(read);
      } else {
        expect([...back], name).toEqual([...bytes]);
      }
    }
  });

  it("keeps a short page short", async () => {
    const { layout, pictureBytes } = await read();
    expect((await written(layout, pictureBytes)).page(SHORT)).toHaveLength(1);
  });

  it("turns an edited lexicon key into one with its own text, and only that key", async () => {
    const { layout, pictureBytes } = await read();
    buttonOn(layout, MAIN, "Banane").label = "Bananen";
    const keys = (await written(layout, pictureBytes)).page(MAIN);

    expect(keys[0]).toMatchObject({
      id: "K-BANANE", hasCustomText: true, displayText: "Bananen", customDisplayText: "Bananen",
      customSpeechText: "Bananen", wordType: "NONE", term: "", picName: "banane",
    });
    expect(keys.slice(1)).toEqual(mainOut.slice(1));
  });

  it("edits a key with its own text in place, keeping what the edit left alone", async () => {
    const { layout, pictureBytes } = await read();
    const essen = buttonOn(layout, MAIN, "Essen");
    essen.metatalk = { ...essen.metatalk, customSpeechText: "", wordType: "FUNC" };
    essen.label = "Mittag";
    const [, , key] = (await written(layout, pictureBytes)).page(MAIN);
    expect(key).toEqual({
      ...mainOut[2], wordType: "FUNC", displayText: "Mittag", customDisplayText: "Mittag",
      customSpeechText: "", customWordAndSpeechForms: [["Mittag"]],
    });
  });

  it("keeps a recording while the key says the same, and drops it once it does not", async () => {
    const { layout, pictureBytes } = await read();
    const bild = buttonOn(layout, MAIN, "Bild");
    Object.assign(bild, { label: "Foto", vocalization: "Bild" });
    expect((await written(layout, pictureBytes)).page(MAIN)[4]).toMatchObject({ isAudioOn: true });
    bild.vocalization = "";
    expect((await written(layout, pictureBytes)).page(MAIN)[4]).toMatchObject({ isAudioOn: false });
  });

  it("keeps a lexicon key when only its picture changes", async () => {
    const { layout, pictureBytes } = await read();
    buttonOn(layout, MAIN, "Banane").symbol = "metacom:banane2";
    const [key] = (await written(layout, pictureBytes)).page(MAIN);
    expect(key).toEqual({ ...mainKeys[0], picName: "banane2" });
  });

  it("names a picture picked from a folder by its file name alone", async () => {
    const { layout, pictureBytes } = await read();
    buttonOn(layout, MAIN, "Banane").symbol = "metacom:Symbole_PNG/PNG_ohne_Rahmen/Obst/banane2";
    const [key] = (await written(layout, pictureBytes)).page(MAIN);
    expect(key).toEqual({ ...mainKeys[0], picName: "banane2" });
  });

  it("follows a page that was renamed", async () => {
    const { layout, pictureBytes } = await read();
    layout.pages[1]!.name = "Mittagessen";
    const { page, json } = await written(layout, pictureBytes);
    expect(page(MAIN)[2]).toEqual({ ...mainOut[2], target: "Mittagessen" });
    expect(json(`Package/Vocab_${VOCAB}/Vocab.json`).pageInfoArray[2].name).toBe("Mittagessen");
  });

  it("writes a new button as a key of its own, in the link cyan when it leads", async () => {
    const { layout, pictureBytes } = await read();
    layout.pages[0]!.buttons.push({
      id: "new-button", row: 0, col: 6, label: "Obst", vocalization: "",
      symbol: "metacom:obst", wordClass: "", act: { kind: "goto", page: FOOD },
    });
    const key = (await written(layout, pictureBytes)).page(MAIN)[5];
    expect(key).toMatchObject({
      id: "NEW-BUTTON", hasCustomText: true, displayText: "Obst", picName: "obst",
      actionType: { rawValue: 3 }, target: "Essen",
      colorType: { rawValue: 0 }, customColorString: "D9FFFFFF",
    });
  });

  it("writes a colour only onto the key whose colour changed", async () => {
    const { layout, pictureBytes } = await read();
    buttonOn(layout, MAIN, "Banane").keyColor = "#fdfdc5";
    delete buttonOn(layout, MAIN, "Essen").keyColor;
    buttonOn(layout, MAIN, "Saft").keyColor = "#d9ffff";
    const keys = (await written(layout, pictureBytes)).page(MAIN);
    // Spelled out where MetaTalk has no colorType for it...
    expect(keys[0]).toMatchObject({ colorType: { rawValue: 0 }, customColorString: "FDFDC5FF" });
    // ...and the link cyan spelled out too, never as colorType 10...
    expect(keys[1]).toMatchObject({ colorType: { rawValue: 0 }, customColorString: "D9FFFFFF" });
    // ...and a colour taken off is no colour at all.
    expect(keys[2].colorType).toEqual({ rawValue: 0 });
    expect(keys[2].customColorString).toBeUndefined();
    // The lexicon key is still one: a colour is not an edit of its word.
    expect(keys[0].termWithForm).toBe("N::BANANE##BASE");
    expect(keys.slice(3)).toEqual(mainOut.slice(3));
  });

  it("writes no colorType 10, and leaves the start key's 5 alone", async () => {
    const { layout, pictureBytes } = await read();
    const { page } = await written(layout, pictureBytes);
    const all = [FAV, MAIN, FOOD, SHORT].flatMap((id) => page(id));
    expect(all.filter((key: { colorType?: { rawValue: number } }) => key.colorType?.rawValue === 10))
      .toEqual([]);
    // The untouched links leave cyan, as the editor shows them.
    expect(page(MAIN)[2]).toMatchObject({ colorType: { rawValue: 0 }, customColorString: "D9FFFFFF" });
    expect(page(MAIN)[6]).toMatchObject({ colorType: { rawValue: 0 }, customColorString: "D9FFFFFF" });
    // A key with a colour of its own keeps it.
    expect(page(MAIN)[7]).toMatchObject({ colorType: { rawValue: 0 }, customColorString: "E83020FF" });
    expect(page(FAV)[1]).toMatchObject({ colorType: { rawValue: 5 } });
    expect(page(FAV)[1].customColorString).toBeUndefined();
    // And the editor still reads a 10 as the cyan.
    expect(buttonOn(layout, MAIN, "Essen").keyColor).toBe("#d9ffff");
  });

  it("gives a new key the colour its button wears", async () => {
    const { layout, pictureBytes } = await read();
    layout.pages[0]!.buttons.push({
      id: "new-red", row: 1, col: 3, label: "Hilfe", vocalization: "", symbol: "",
      wordClass: "", act: { kind: "goto", page: SHORT }, keyColor: "#e83020",
    });
    expect((await written(layout, pictureBytes)).page(MAIN)[8])
      .toMatchObject({ colorType: { rawValue: 0 }, customColorString: "E83020FF" });
  });

  it("empties the cell of a deleted button", async () => {
    const { layout, pictureBytes } = await read();
    const main = layout.pages[0]!;
    main.buttons = main.buttons.filter((one) => one.label !== "Saft");
    expect((await written(layout, pictureBytes)).page(MAIN)[1].actionType).toEqual({ rawValue: 0 });
  });

  it("takes the picture and the recording along when a key moves page", async () => {
    const { layout, pictureBytes } = await read();
    const bild = buttonOn(layout, MAIN, "Bild");
    layout.pages[0]!.buttons.splice(layout.pages[0]!.buttons.indexOf(bild), 1);
    layout.pages[1]!.buttons.push({ ...bild, row: 3, col: 6 });
    const { members, page } = await written(layout, pictureBytes);
    expect(page(FOOD)[23]).toEqual(mainKeys[4]);
    expect(members.has(`Package/Vocab_${VOCAB}/Page_${FOOD}/KP_K-ICON.png`)).toBe(true);
    expect(members.has(`Package/Vocab_${VOCAB}/Page_${FOOD}/KA_K-ICON.caf`)).toBe(true);
  });

  it("gives a copied key an id of its own", async () => {
    const { layout, pictureBytes } = await read();
    const banane = buttonOn(layout, MAIN, "Banane");
    layout.pages[1]!.buttons.push({ ...banane, col: 2 });
    const copy = (await written(layout, pictureBytes)).page(FOOD)[1];
    expect(copy.id).not.toBe("K-BANANE");
    expect({ ...copy, id: "K-BANANE" }).toEqual(mainKeys[0]);
  });

  it("drops a picture it cannot carry, and says so", async () => {
    const { layout } = await read();
    const { out, page } = await written(layout, async () => null);
    expect(out.missing).toBe(1);
    expect(page(MAIN)[4]).toMatchObject({ hasCustomImage: false });
  });

  it("refuses a Sammlung whose grid is no longer the vocabulary's", async () => {
    const { layout, pictureBytes } = await read();
    layout.grid = { rows: 5, columns: 9 };
    await expect(writeVocabulary(layout, "x", pictureBytes))
      .rejects.toSatisfy((error) => error instanceof MetaTalkRefused && error.code === "grid");
  });

  it("names the file with its grid, the way MetaTalk does", async () => {
    const { layout } = await read();
    expect(vocabularyFileName("bente", layout)).toBe("bente.4x7.mt40");
    expect(vocabularyFileName("probe.4x7", layout)).toBe("probe.4x7.mt40");
  });
});

describe("the zip it comes in", () => {
  it("is refused when encrypted, which is what an .mt50 is", async () => {
    const bytes = await zipBytes([{ name: "a.json", data: encode({}) }]);
    // Bit 0 of the flags, in the central directory entry the reader trusts.
    const view = new DataView(bytes.buffer);
    for (let at = bytes.length - 22; at >= 0; at--) {
      if (view.getUint32(at, true) === 0x06054b50) {
        const central = view.getUint32(at + 16, true);
        view.setUint16(central + 8, view.getUint16(central + 8, true) | 1, true);
        break;
      }
    }
    await expect(readZip(bytes)).rejects.toSatisfy(
      (error) => error instanceof ZipUnreadable && error.reason === "encrypted");
  });
});

describe("METACOM names, which the talker spells in lower case", () => {
  /** The folder's spelling of the pictures the fixture names, as
   *  symbols.metacomLibraryName() answers: its own name, ignoring case. */
  const folder = ["daistFB", "traurigFB", "apfel", "banane"];
  const library = (name: string) =>
    folder.find((one) => one.toLowerCase() === name.toLowerCase()) ?? null;

  it("folds every name", () => {
    expect(talkerPicName("Sofa")).toBe("sofa");
    expect(talkerPicName("heizungSW")).toBe("heizungsw");
    expect(talkerPicName("kuschelnFB_dh")).toBe("kuschelnfb_dh");
    expect(talkerPicName("STOPProt")).toBe("stopprot");
    expect(talkerPicName("tee_fb")).toBe("tee_fb");
  });

  it("writes a picture picked in the editor in lower case, folders and all", async () => {
    const { layout, pictureBytes } = await read();
    buttonOn(layout, MAIN, "Banane").symbol = "metacom:Symbole_PNG/PNG_ohne_Rahmen/Moebel/Sofa";
    buttonOn(layout, MAIN, "Saft").symbol = "metacom:heizungSW";
    buttonOn(layout, MAIN, "Essen").symbol = "metacom:kuschelnFB_dh";
    const keys = (await written(layout, pictureBytes)).page(MAIN);
    expect(keys[0].picName).toBe("sofa");
    expect(keys[1].picName).toBe("heizungsw");
    expect(keys[2].picName).toBe("kuschelnfb_dh");
  });

  it("reads the talker's name as the folder spells it, and writes it back as the talker does", async () => {
    const vocabulary = readVocabulary(await fixture(), library);
    const layout = JSON.parse(JSON.stringify(vocabulary.layout)) as AppLayout;
    expect(buttonOn(layout, FOOD, "da").symbol).toBe("metacom:daistFB");
    const { page } = await written(layout, async () => null);
    // FB -> fb -> FB -> fb: the record comes back as it was read.
    expect(page(FOOD)[10]).toEqual(pages[FOOD].keys[10]);
  });

  it("keeps the talker's name where the folder has none like it, or no folder is there", async () => {
    const { layout } = await read();
    expect(buttonOn(layout, FOOD, "da").symbol).toBe("metacom:daistfb");
    const none = readVocabulary(await fixture(), () => null);
    expect(buttonOn(none.layout, FOOD, "da").symbol).toBe("metacom:daistfb");
  });

  it("keeps an untouched key's picName as it was read: MetaTalk's M_empty stays", async () => {
    const { layout, pictureBytes } = await read();
    // K-ICON was read with picName "M_empty" and a picture of its own.
    expect(buttonOn(layout, MAIN, "Bild").symbol).toBe("KP_K-ICON.png");
    expect((await written(layout, pictureBytes)).page(MAIN)[4].picName).toBe("M_empty");
  });

  it("writes an untouched key's record name in lower case, but MetaTalk's M_empty", async () => {
    const { layout, pictureBytes } = await read();
    // Records as an earlier export of this editor left them, on untouched keys.
    const records = ["Sofa", "heizungSW", "kuschelnFB_dh", "M_empty", "m_home"];
    const main = layout.pages[0]!;
    records.forEach((picName, at) => {
      const id = `K-REC-${at}`;
      main.buttons.push({
        id, row: 3, col: at + 1, label: picName, vocalization: "", symbol: `metacom:${picName}`,
        wordClass: "", act: { kind: "append" },
        metatalk: { ...lexicon(id, picName, "N", picName), displayText: picName },
      });
    });
    const keys = (await written(layout, pictureBytes)).page(MAIN);
    expect(keys.slice(18, 23).map((key: { picName: string }) => key.picName))
      .toEqual(["sofa", "heizungsw", "kuschelnfb_dh", "M_empty", "m_home"]);
  });

  it("writes an untouched key whose record an earlier export left in FB as fb", async () => {
    const { layout, pictureBytes } = await read();
    expect(buttonOn(layout, FOOD, "traurig").symbol).toBe("metacom:traurigFB");
    const key = (await written(layout, pictureBytes)).page(FOOD)[11];
    expect(key).toEqual({ ...pages[FOOD].keys[11], picName: "traurigfb" });
  });
});

/* adr/0028: MetaTalk is a Ziel of its own. The move is one field, and the
 * promise that goes with it is that nothing a device reads changes - the
 * .mt40 and the vorlaut-App package come out byte for byte as they did when a
 * MetaTalk Sammlung was an "app" one with records beside it. */
describe("MetaTalk as the third Ziel", () => {
  it("reads as one", async () => {
    const { layout } = await read();
    expect(layout.target).toBe("metatalk");
  });

  it("is moved there from the old shape, and nothing else is", async () => {
    const { layout } = await read();
    const old = { ...structuredClone(layout), target: "app" as const };
    expect(bringForward(old)).toBe(true);
    expect(old).toEqual(layout);
    expect(bringForward(old)).toBe(false);
    const tablet = { ...structuredClone(layout), target: "app" as const, metatalk: undefined };
    delete tablet.metatalk;
    expect(bringForward(tablet)).toBe(false);
    expect(tablet.target).toBe("app");
  });

  it("writes the same .mt40 as before the move", async () => {
    const { layout, pictureBytes } = await read();
    const before = await written({ ...structuredClone(layout), target: "app" }, pictureBytes);
    const after = await written(layout, pictureBytes);
    expect([...after.members.keys()]).toEqual([...before.members.keys()]);
    for (const [name, bytes] of after.members) expect(bytes, name).toEqual(before.members.get(name));
  });

  it("writes the same vorlaut-App package as before the move", async () => {
    const { layout } = await read();
    const input = (one: AppLayout) => ({
      collection: { id: "c", name: "Probe", updatedAt: 0 }, layout: one,
      images: new Map(), sounds: new Map(), voice: "",
    });
    const before = await packageBytes(buildAppPackage(input({ ...structuredClone(layout), target: "app" })));
    const after = await packageBytes(buildAppPackage(input(layout)));
    expect(after).toEqual(before);
  });

  it("never writes a page's button from column one over another key", async () => {
    const { layout, pictureBytes } = await read();
    const clean = (await written(layout, pictureBytes)).page(MAIN);
    const main = layout.pages.find((one) => one.name === "_MAIN")!;
    main.buttons.push(buttonOn(layout, MAIN, main.buttons[0]!.label) && {
      ...main.buttons[0]!, id: "STRAY", row: 1, col: 0, label: "stray",
    });
    expect((await written(layout, pictureBytes)).page(MAIN)).toEqual(clean);
  });

  it("is the one Ziel whose Raster is fixed and whose keys have a colour", () => {
    expect(TARGETS.metatalk).toMatchObject({ shape: "grid", rasterChanges: false, keyColor: true, press: false });
    for (const [target, facts] of Object.entries(TARGETS)) {
      expect(facts.shape, target).toBe(shapeOf(target as keyof typeof TARGETS));
    }
  });
});

/* The Seitenpaket: one or more Seiten, for MetaTalk to add to the vocabulary
 * open on the iPad. Shaped like Cidar's own page packages; where a key's own
 * picture goes inside one is unproven until an iPad has imported it. */
describe("a page package", () => {
  it("holds the chosen pages, keyed exactly as the vocabulary has them", async () => {
    const { layout, pictureBytes } = await read();
    const food = layout.pages.find((one) => one.name === "Essen")!;
    const whole = await written(layout, pictureBytes);
    const out = await writePagePackage(layout, [food.id], pictureBytes);
    const members = await readZip(await zipBytes(out.members));
    const json = (name: string) => JSON.parse(new TextDecoder().decode(members.get(name)!));

    expect(json(PACKAGE_INFO)).toEqual({
      packageVersion: "4.0", packageType: "page",
      pageInfos: [expect.objectContaining({ pageType: "page", id: FOOD, name: "Essen", template: "keyGrid", version: "4.0" })],
    });
    expect([...members.keys()].filter((name) => name.endsWith(".json")).sort())
      .toEqual([`Package/Page_${FOOD}/Page.json`, PACKAGE_INFO]);
    expect(json(`Package/Page_${FOOD}/Page.json`).keyArray).toEqual(whole.page(FOOD));
  });

  it("refuses no pages, and is named after its page", async () => {
    const { layout, pictureBytes } = await read();
    await expect(writePagePackage(layout, [], pictureBytes)).rejects.toBeInstanceOf(MetaTalkRefused);
    expect(pagePackageFileName("Bente", layout, ["Mein Wochenende"])).toBe("Mein_Wochenende.4x7.mt40");
    expect(pagePackageFileName("Bente", layout, ["a", "b"])).toBe("Bente-Seiten.4x7.mt40");
  });
});

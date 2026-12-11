import { expect, test } from "@playwright/test";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readZip, zipBytes } from "../src/data/zip.js";
import { PACKAGE_INFO } from "../src/data/metatalk.js";
import { label } from "./diy.js";
import { openCollectionSettings, openPanel, pageMenuIs, pickExport, pickPageMenu } from "./sheets.js";

/* A key's own picture goes to MetaTalk as a 133x111 PNG on white, whatever it
 * was kept as.
 *
 * MetaTalk takes PNG and nothing else, and the export used to leave out - and
 * count as missing - every picture that was not one. That was every photo: a
 * phone takes JPEGs, and an iPhone's HEIC is made a JPEG when it is chosen
 * (shell/pieces/Pick.svelte) or, chosen before that, was kept as it came. And
 * MetaTalk draws a picture at its pixel size, so one carried at the size it was
 * uploaded covered the talker's page; every picture in its own Silben.4x7 is
 * 133x111.
 *
 * The vocabulary below brings four keys with pictures of their own, under the
 * names MetaTalk gives them: a PNG, a JPEG, a HEIC and a HEIC that is damaged.
 * Read in, they are kept as they came - which is the state a chosen photo is
 * in - and written out again through the menu.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => new Uint8Array(readFileSync(join(HERE, "fixtures", name)));

const VOCAB = "AAAAAAAA-0000-4000-8000-000000000003";
const PAGES = { shared: "SHARED00", main: "MAIN0000" };
const DIR = `Package/Vocab_${VOCAB}/`;
const KEYS = { png: "KEY-PNG", jpeg: "KEY-JPEG", heic: "KEY-HEIC", broken: "KEY-BROKEN" } as const;
const PICTURES: Record<keyof typeof KEYS, string> = {
  png: "wide.png", jpeg: "wide.jpg", heic: "wide.heic", broken: "broken.heic",
};

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const own = (id: string) => ({
  wordType: "NONE", hasCustomText: true, displayText: id, customDisplayText: id,
  customSpeechText: id, actionType: { rawValue: 1 }, colorType: { rawValue: 0 }, id,
  hasCustomImage: true, isKeyOn: true, picName: "@",
});

function vocabulary(): Promise<Uint8Array> {
  return zipBytes([
    { name: PACKAGE_INFO, data: encode({ packageVersion: "4.0", packageType: "vocab",
      vocabInfo: { format: "4x7", lang: "de", id: VOCAB, baseVocabID: "BASE", version: "4.0",
                   template: "keyGrid", name: "Fotos.4x7" } }) },
    { name: `${DIR}Vocab.json`, data: encode({ pageInfoArray: [
      { pageType: "page", id: PAGES.shared, lang: "de", name: "_Favorites", template: "keyGrid", version: "4.0" },
      { pageType: "page", id: PAGES.main, lang: "de", name: "_MAIN", template: "keyGrid", version: "4.0" },
    ] }) },
    { name: `${DIR}Page_${PAGES.shared}/Page.json`, data: encode({ keyArray: [] }) },
    { name: `${DIR}Page_${PAGES.main}/Page.json`,
      data: encode({ keyArray: Object.values(KEYS).map(own) }) },
    ...(Object.keys(KEYS) as (keyof typeof KEYS)[]).map((which) => ({
      name: `${DIR}Page_${PAGES.main}/KP_${KEYS[which]}.png`, data: fixture(PICTURES[which]),
    })),
  ]);
}

const isPng = (bytes: Uint8Array) => [0x89, 0x50, 0x4e, 0x47].every((byte, at) => bytes[at] === byte);

/** What the browser makes of a PNG: its size, whether every pixel is opaque,
 *  and the colour at the top middle and the centre, as "r,g,b". */
const look = (page: import("@playwright/test").Page, png: Uint8Array) =>
  page.evaluate(async (bytes) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const at = (x: number, y: number) => [...data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)].join(",");
    let opaque = true;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) opaque = false;
    return { width: image.width, height: image.height, opaque,
             top: at(image.width >> 1, 2), centre: at(image.width >> 1, image.height >> 1) };
  }, [...png]);

test("every picture goes to MetaTalk as a 133x111 PNG on white, and only a damaged one is missing", async ({ page }) => {
  await page.goto("./");
  const file = test.info().outputPath("Fotos.4x7.mt40");
  writeFileSync(file, await vocabulary());
  await page.locator("#boardFile").setInputFiles(file);
  await expect(page.locator("#appGrid .cell")).toHaveCount(28);

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 45_000 }),
    pickExport(page, "metatalk"),
  ]);
  const members = await readZip(new Uint8Array(readFileSync(await download.path())));
  const picture = (which: keyof typeof KEYS) => [...members].find(([name]) =>
    name.endsWith(`/KP_${KEYS[which]}.png`))?.[1];

  // All three wider than 133:111, so each fills the width and leaves a
  // white band above and below - the PNG too, which used to go as it came.
  for (const which of ["png", "jpeg", "heic"] as const) {
    const bytes = picture(which);
    expect(bytes && isPng(bytes), `${which} as a PNG`).toBe(true);
    const seen = await look(page, bytes!);
    expect(seen, which).toMatchObject({ width: 133, height: 111, opaque: true, top: "255,255,255" });
    expect(seen.centre, `${which}'s middle is the picture`).not.toBe("255,255,255");
  }
  expect(picture("broken")).toBeUndefined();
  await expect(page.locator("#status"))
    .toHaveText(label("ui.metatalk_exported_missing", { name: "Fotos.4x7", n: 1 }));
});

/* The talker names every METACOM picture in lower case - "daistfb" for the
 * folder's daistFB.png, "heizungsw" for heizungSW.png. A vocabulary read from
 * the talker has to draw the folder's pictures here, and go back to the talker
 * in lower case. */
test("a talker's lower-case names are drawn from the folder's files, and go back in lower case", async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
  await page.goto("./");
  const dir = `Package/Vocab_${VOCAB}/`;
  const file = test.info().outputPath("Farben.4x7.mt40");
  writeFileSync(file, await zipBytes([
    { name: PACKAGE_INFO, data: encode({ packageVersion: "4.0", packageType: "vocab",
      vocabInfo: { format: "4x7", lang: "de", id: VOCAB, baseVocabID: "BASE", version: "4.0",
                   template: "keyGrid", name: "Farben.4x7" } }) },
    { name: `${dir}Vocab.json`, data: encode({ pageInfoArray: [
      { pageType: "page", id: PAGES.shared, lang: "de", name: "_Favorites", template: "keyGrid", version: "4.0" },
      { pageType: "page", id: PAGES.main, lang: "de", name: "_MAIN", template: "keyGrid", version: "4.0" },
    ] }) },
    { name: `${dir}Page_${PAGES.shared}/Page.json`, data: encode({ keyArray: [] }) },
    { name: `${dir}Page_${PAGES.main}/Page.json`, data: encode({ keyArray: [
      { ...own("KEY-DAIST"), hasCustomImage: false, picName: "daistfb" },
      { ...own("KEY-HEIZUNG"), hasCustomImage: false, picName: "heizungsw" },
    ] }) },
  ]));
  await page.locator("#boardFile").setInputFiles(file);
  await expect(page.locator("#appGrid .cell")).toHaveCount(28);

  const root = join(test.info().outputPath("folder"), "METACOM");
  mkdirSync(join(root, "PNG_ohne_Rahmen"), { recursive: true });
  for (const name of ["daistFB", "heizungSW"]) {
    copyFileSync(join(HERE, "fixtures", "wide.png"), join(root, "PNG_ohne_Rahmen", `${name}.png`));
  }
  await openCollectionSettings(page);
  await openPanel(page, "#symbolPanel");
  await page.locator("input[webkitdirectory]").setInputFiles(test.info().outputPath("folder"));
  await page.locator("#collectionSheetClose").click();
  await expect(page.locator("#collectionSheet")).toBeHidden();
  // wide.png is 24 pixels across: the folder's picture, not a placeholder.
  await expect.poll(() => page.locator("#appGrid .cell img.cell__pic").evaluateAll((all) =>
    all.map((img) => (img as HTMLImageElement).naturalWidth))).toEqual([24, 24]);

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 45_000 }),
    pickExport(page, "metatalk"),
  ]);
  const members = await readZip(new Uint8Array(readFileSync(await download.path())));
  const keys = JSON.parse(new TextDecoder().decode(members.get(`${dir}Page_${PAGES.main}/Page.json`)!)).keyArray;
  expect(keys.slice(0, 2).map((key: { picName: string }) => key.picName)).toEqual(["daistfb", "heizungsw"]);
});

/* adr/0028: a MetaTalk Sammlung is offered only what its .mt40 carries. No
 * Bedienung, which the vorlaut-App alone reads; no grid size or first
 * column, which the vocabulary owns; a Stimme that says it is only for
 * listening here; and no "Zur Startseite machen". */
test("a MetaTalk Sammlung offers only what MetaTalk reads", async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
  await page.goto("./");
  const file = test.info().outputPath("Fotos.4x7.mt40");
  writeFileSync(file, await vocabulary());
  await page.locator("#boardFile").setInputFiles(file);
  await expect(page.locator("#appGrid .cell")).toHaveCount(28);
  await expect(page.locator(".collections__sub", { hasText: "MetaTalk" }))
    .toHaveText(label("ui.collection_row_metatalk", { rows: 4, columns: 7 }));

  await openCollectionSettings(page);
  await expect(page.locator("#collectionAccessPanel")).toHaveCount(0);
  await expect(page.locator("#collectionEditorState")).toContainText("MetaTalk");
  await openPanel(page, "#collectionEditorPanel");
  await expect(page.locator("#collectionEditorPanel p.note")).toHaveText(label("ui.app_grid_fixed_note"));
  await expect(page.locator("#collectionEditorPanel .row--apply")).toHaveCount(0);
  await expect(page.locator("#voicePanel > summary .section")).toHaveText(label("ui.voice_preview"));
  await page.locator("#collectionSheetClose").click();

  await pageMenuIs(page, ["ui.app_page_export", "ui.app_page_delete"]);

  // And its export asks only how much: the iPad sets its own voice and
  // timings, so neither Bedienung nor a sleep time is here.
  await page.locator("#collectionExport").click();
  await expect(page.locator("#exportFor")).toHaveText(label("ui.collection_export_for_metatalk"));
  await expect(page.locator('input[name="exportScope"][value="all"]')).toBeChecked();
  await expect(page.locator("#appPressLabel, #talkerSleepLabel")).toHaveCount(0);
  await expect(page.locator("#exportSend")).toHaveCount(0);
});

/* The third card of "+ Neue Sammlung" (adr/0028). A MetaTalk Sammlung is
 * never made empty, so the card's button is the file picker, and the
 * vocabulary that comes in is the new Sammlung. */
test("a MetaTalk Sammlung is made from its vocabulary, out of the new-Sammlung card", async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
  await page.goto("./");
  const file = test.info().outputPath("Fotos.4x7.mt40");
  writeFileSync(file, await vocabulary());

  await page.locator("#collectionNew").click();
  const asked = page.locator("dialog[open]");
  await asked.locator("#collectionTarget-metatalk").click();
  const go = asked.getByRole("button", { name: label("ui.collection_target_metatalk_go") });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), go.click()]);
  await expect(asked).toHaveCount(0);
  await chooser.setFiles(file);

  await expect(page.locator("#appGrid .cell")).toHaveCount(28);
  await expect(page.locator(".collections__sub", { hasText: "MetaTalk" }))
    .toHaveText(label("ui.collection_row_metatalk", { rows: 4, columns: 7 }));
});

/* A Seitenpaket from the page's own ⋯ (adr/0028): the export sheet opens on
 * "Einzelne Seiten" with this page chosen, and Speichern writes a page
 * package - packageType "page", the page under Package/, no vocabulary. */
test("one page leaves as a MetaTalk page package, from the page's own menu", async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
  await page.goto("./");
  const file = test.info().outputPath("Fotos.4x7.mt40");
  writeFileSync(file, await vocabulary());
  await page.locator("#boardFile").setInputFiles(file);
  await expect(page.locator("#appGrid .cell")).toHaveCount(28);

  await pickPageMenu(page, "ui.app_page_export");
  const asked = page.locator("dialog.sheet--choices");
  await expect(asked.locator('input[name="exportScope"][value="pages"]')).toBeChecked();
  await expect(asked.locator("#exportPages .export__chip.on")).toHaveText(["✓ _MAIN"]);

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 45_000 }),
    asked.locator("#exportLead").click(),
  ]);
  expect(download.suggestedFilename()).toBe("_MAIN.4x7.mt40");
  const members = await readZip(new Uint8Array(readFileSync(await download.path())));
  const info = JSON.parse(new TextDecoder().decode(members.get(PACKAGE_INFO)!));
  expect(info).toMatchObject({ packageType: "page", pageInfos: [{ name: "_MAIN" }] });
  expect([...members.keys()].some((name) => name.startsWith("Package/Vocab_"))).toBe(false);
  expect(members.has(`Package/Page_${PAGES.main}/Page.json`)).toBe(true);

  // With nothing chosen there is nothing to save.
  await pickPageMenu(page, "ui.app_page_export");
  await asked.locator("#exportPages .export__chip.on").click();
  await expect(asked.locator("#exportLead")).toBeDisabled();

  // "+ Seite" offers it back, and its list hangs from the button's left
  // edge into the sheet - right-aligned, it ran out past the sheet's left
  // edge and lost the start of every name.
  await asked.getByRole("button", { name: label("ui.export_page_add") }).click();
  const offered = page.locator('[role="menuitem"]', { hasText: "_MAIN" });
  await expect(offered).toBeVisible();
  const sheetBox = (await asked.boundingBox())!;
  const menuBox = (await page.locator(".menu").filter({ has: offered }).boundingBox())!;
  expect(menuBox.x).toBeGreaterThanOrEqual(sheetBox.x);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(sheetBox.x + sheetBox.width);
  await offered.click();
  await expect(asked.locator("#exportPages .export__chip.on")).toHaveText(["✓ _MAIN"]);
});

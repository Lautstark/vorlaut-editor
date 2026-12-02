import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { zipBytes } from "../src/data/zip.js";
import { PACKAGE_INFO } from "../src/data/metatalk.js";
import { openCollectionSettings, openPanel, openSettings } from "./sheets.js";

/* A cell's picture belongs to the page on screen, from the moment it is.
 *
 * The grid's cells are seats, kept from one page to the next, so the <img>
 * that drew a picture on one page is the one asked for the next page's. It
 * used to keep the old picture until the new one had been read, decoded and
 * encoded again through a canvas - and on a board of METACOM references that
 * was a second and more of the previous page's pictures under this page's
 * words. Reported off a MetaTalk vocabulary: every key on „Tiere" wearing the
 * picture of the key in the same seat on „Tiere2", the shared column right,
 * because nothing in it had changed.
 *
 * So the fixture is that shape and nothing else: a MetaTalk vocabulary of two
 * full pages and a shared column, every picture a METACOM name, and a folder
 * the names resolve in. The folder goes in through bildquelle's own way of
 * taking one - the directory input SymbolePanel draws - so the read is a real
 * read. Each picture is a different width, which is what says which one a
 * cell is showing without looking at pixels: p<n> is 10+n wide, q<n> 60+n.
 */

const VOCAB = "AAAAAAAA-0000-4000-8000-000000000002";
const PAGES = { shared: "SHARED00", first: "FIRST000", second: "SECOND00", third: "THIRD000" };
/** Twenty-three picture keys and one link, on each of the two pages. */
const KEYS = 23;

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const lexicon = (id: string, picName: string) => ({
  actionType: { rawValue: 1 }, colorType: { rawValue: 0 }, displayText: `${picName}-word`,
  hasCustomImage: false, hasCustomText: false, id, isAudioOn: false, isKeyOn: true,
  lang: { rawValue: 0 }, picName, term: picName.toUpperCase(),
  termWithForm: `N::${picName.toUpperCase()}##BASE`, wordForm: "BASE", wordType: "N",
});
const link = (id: string, label: string, target: string) => ({
  wordType: "NONE", hasCustomText: true, target, displayText: label, picName: "@",
  customSpeechText: label, actionType: { rawValue: 3 }, colorType: { rawValue: 10 }, id,
  customDisplayText: label, hasCustomImage: false, isKeyOn: true,
});
const page = (prefix: string, back: object) => [
  ...Array.from({ length: KEYS }, (_, at) => lexicon(`${prefix}${at}`, `${prefix}${at}`)),
  back,
];

function vocabulary(): Promise<Uint8Array> {
  const dir = `Package/Vocab_${VOCAB}/`;
  const pages = {
    [PAGES.shared]: { name: "_Favorites", keys: [lexicon("F0", "f0")] },
    [PAGES.first]: { name: "_MAIN", keys: page("p", link("TO-SECOND", "Second", "Second")) },
    [PAGES.second]: { name: "Second", keys: page("q", link("TO-FIRST", "First", "_MAIN")) },
    // No key leads here: the page list is the only way in.
    [PAGES.third]: { name: "Third", keys: page("r", link("BACK", "First", "_MAIN")) },
  };
  return zipBytes([
    { name: PACKAGE_INFO, data: encode({ packageVersion: "4.0", packageType: "vocab",
      vocabInfo: { format: "4x7", lang: "de", id: VOCAB, baseVocabID: "BASE", version: "4.0",
                   template: "keyGrid", name: "Pictures.4x7" } }) },
    { name: `${dir}Vocab.json`, data: encode({ pageInfoArray: Object.entries(pages).map(
      ([id, { name }]) => ({ pageType: "page", id, lang: "de", name, template: "keyGrid",
                             version: "4.0" })) }) },
    ...Object.entries(pages).map(([id, { keys }]) => ({
      name: `${dir}Page_${id}/Page.json`, data: encode({ keyArray: keys }) })),
  ]);
}

/** A PNG of one colour, as small as a PNG gets. */
function png(width: number, rgb: readonly [number, number, number]): Buffer {
  const height = 8;
  const row = Buffer.from([0, ...Array.from({ length: width }, () => rgb).flat()]);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(4 + body.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 4 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // bits per channel
  head[9] = 2; // truecolour
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk("IEND", Buffer.alloc(0))]);
}

function crc32(bytes: Buffer): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

/** The folder, written to disk the way METACOM ships one. */
function folder(at: string): string {
  const root = join(at, "METACOM");
  const inner = join(root, "PNG_ohne_Rahmen");
  mkdirSync(inner, { recursive: true });
  writeFileSync(join(inner, "f0.png"), png(5, [0, 160, 0]));
  for (let n = 0; n < KEYS; n++) {
    writeFileSync(join(inner, `p${n}.png`), png(10 + n, [200, 0, 0]));
    writeFileSync(join(inner, `q${n}.png`), png(60 + n, [0, 0, 200]));
    writeFileSync(join(inner, `r${n}.png`), png(110 + n, [200, 200, 0]));
  }
  return root;
}

/** The width each cell's picture is showing, in grid order: 0 for no picture. */
const shown = (page: Page) => page.locator("#appGrid .cell").evaluateAll((cells) =>
  cells.map((cell) => (cell.querySelector("img.cell__pic") as HTMLImageElement | null)
    ?.naturalWidth ?? 0));

/** What each cell should show on one page: the shared column, then the six
 *  seats of each row, with the link in the last one and no picture on it. */
function expected(prefix: "p" | "q" | "r"): number[] {
  const base = { p: 10, q: 60, r: 110 }[prefix];
  return Array.from({ length: 28 }, (_, at) => {
    const row = Math.floor(at / 7);
    const col = at % 7;
    if (col === 0) return row === 0 ? 5 : 0;
    const key = row * 6 + col - 1;
    return key < KEYS ? base + key : 0;
  });
}

/** Moves to a page by its row in the list, and reads the grid in the first
 *  frame after the press - which is when the old picture used to still be up,
 *  and when a cell has to be either this page's picture or nothing. */
const moveTo = (page: Page, name: string) => page.evaluate(async (name) => {
  const row = [...document.querySelectorAll<HTMLElement>(".pagelist__item")]
    .find((one) => one.textContent?.includes(name));
  if (!row) throw new Error(`no page called ${name}`);
  row.click();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return [...document.querySelectorAll("#appGrid .cell")].map((cell) =>
    (cell.querySelector("img.cell__pic") as HTMLImageElement | null)?.naturalWidth ?? 0);
}, name);

test("a page's pictures are its own from the first frame, not the last page's",
  async ({ page }) => {
    page.on("pageerror", (error) => { throw error; });
    await page.goto("./");
    const file = test.info().outputPath("Pictures.4x7.mt40");
    writeFileSync(file, await vocabulary());
    await page.locator("#boardFile").setInputFiles(file);
    await expect(page.locator("#appGrid .cell")).toHaveCount(28);

    await openCollectionSettings(page);
    await openPanel(page, "#symbolPanel");
    await page.locator("input[webkitdirectory]")
      .setInputFiles(folder(test.info().outputPath("folder")));
    await page.locator("#collectionSheetClose").click();
    await expect(page.locator("#collectionSheet")).toBeHidden();
    await expect.poll(() => shown(page)).toEqual(expected("p"));

    /* There and back twice. The second visit is the case a cache would hide
     * and the reported one did not: every page had been seen before. */
    for (const [name, prefix, other] of [
      ["Second", "q", "p"], ["_MAIN", "p", "q"], ["Second", "q", "p"], ["_MAIN", "p", "q"],
    ] as const) {
      const first = await moveTo(page, name);
      const want = expected(prefix);
      const wrong = expected(other);
      // Each cell this page's picture, or none yet - never the one that was
      // in its seat a moment ago. The shared column is the same on both pages,
      // which is why it is left out: it is the column that was never wrong.
      first.forEach((width, at) => {
        if (at % 7 === 0 || wrong[at] === 0) return;
        expect(width, `cell ${at} on ${name}, in the first frame`).not.toBe(wrong[at]);
        expect([0, want[at]], `cell ${at} on ${name}, in the first frame`).toContain(width);
      });
      await expect.poll(() => shown(page)).toEqual(want);
    }
  });

/* A folder whose every call costs something, and a page somebody has not
 * opened yet.
 *
 * A METACOM picture is two calls into the folder the first time it is shown,
 * and the provider keeps it after that - so what a page costs the first time
 * depends on what a call costs, and a real folder in a real browser answered
 * a page in one to five seconds where the stand-in folder above answers in a
 * hundred milliseconds. The editor reads the pictures of every other page,
 * the nearest first, while nobody is waiting (backend/local.ts, readAhead),
 * and this is the measurement that says it does: once the reading has
 * settled, neither the press that follows a key's link nor the one that opens
 * a page from the list makes a call into the folder at all.
 *
 * The folder is a real directory handle, because a handle is the way Chrome
 * keeps a folder and the only way that has calls to count - the file list the
 * test above uses is read once, whole, when it is chosen. Origin-private
 * storage holds the files and stands in for the picker; every call on a
 * handle waits its turn and then 30 ms. Without the reading ahead each press
 * below made 46 calls - two a picture and the folder - and took 1.5 s; with
 * it reading only the four pages a page's own keys lead to, the second still
 * made 46.
 */
test("a page has its pictures before anybody opens it, by a key or from the list",
  async ({ page }) => {
    page.on("pageerror", (error) => { throw error; });
    await page.addInitScript(() => {
      const held = window as unknown as { price: number; calls: number };
      held.price = 0;
      held.calls = 0;
      let queue: Promise<unknown> = Promise.resolve();
      const wait = () => {
        held.calls += 1;
        const mine = queue.then(() => new Promise((done) => setTimeout(done, held.price)));
        queue = mine;
        return mine;
      };
      const priced = (proto: object, key: string) => {
        const target = proto as Record<string, (...args: unknown[]) => Promise<unknown>>;
        const real = target[key]!;
        target[key] = async function (this: unknown, ...args: unknown[]) {
          await wait();
          return real.apply(this, args);
        };
      };
      priced(FileSystemDirectoryHandle.prototype, "getDirectoryHandle");
      priced(FileSystemDirectoryHandle.prototype, "getFileHandle");
      priced(FileSystemFileHandle.prototype, "getFile");
      (window as unknown as { showDirectoryPicker: () => Promise<unknown> }).showDirectoryPicker =
        async () => (await navigator.storage.getDirectory()).getDirectoryHandle("METACOM");
    });
    await page.goto("./");

    const pictures: Record<string, string> = { "f0.png": png(5, [0, 160, 0]).toString("base64") };
    for (let n = 0; n < KEYS; n++) {
      pictures[`p${n}.png`] = png(10 + n, [200, 0, 0]).toString("base64");
      pictures[`q${n}.png`] = png(60 + n, [0, 0, 200]).toString("base64");
      pictures[`r${n}.png`] = png(110 + n, [200, 200, 0]).toString("base64");
    }
    await page.evaluate(async (pictures) => {
      const root = await navigator.storage.getDirectory();
      const inner = await (await root.getDirectoryHandle("METACOM", { create: true }))
        .getDirectoryHandle("PNG_ohne_Rahmen", { create: true });
      for (const [name, data] of Object.entries(pictures)) {
        const out = await (await inner.getFileHandle(name, { create: true })).createWritable();
        await out.write(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
        await out.close();
      }
    }, pictures);

    const file = test.info().outputPath("Pictures.4x7.mt40");
    writeFileSync(file, await vocabulary());
    await page.locator("#boardFile").setInputFiles(file);
    await expect(page.locator("#appGrid .cell")).toHaveCount(28);

    // Connected the way Chrome connects one: through the picker, from the gear.
    await openSettings(page);
    const panel = page.locator("details", { has: page.locator("input[webkitdirectory]") });
    if ((await panel.getAttribute("open")) === null) await panel.locator("> summary").click();
    await panel.getByRole("button", { name: /^(Set up|Einrichten)/ }).click();
    await panel.locator("button.primary").first().click();
    await expect(page.locator("#voices")).toContainText(`${3 * KEYS + 1}`);
    await page.locator("#voiceClose").click();
    await expect.poll(() => shown(page)).toEqual(expected("p"));

    /* From here on a call costs 30 ms and waits for the one before it. Then
     * nothing is pressed until the folder has gone quiet - which is the
     * reading ahead finishing, and is the moment somebody looking at the page
     * would reach for a key. */
    const calls = () => page.evaluate(() => (window as unknown as { calls: number }).calls);
    await page.evaluate(() => { (window as unknown as { price: number }).price = 30; });
    let before = -1;
    await expect.poll(async () => {
      const now = await calls();
      const settled = now === before;
      before = now;
      return settled;
    }, { intervals: [500] }).toBe(true);

    await page.evaluate(() => { (window as unknown as { calls: number }).calls = 0; });
    await page.locator("#appGrid .cell").nth(27).locator(".cell__follow").click();
    await expect.poll(() => shown(page)).toEqual(expected("q"));
    expect(await calls()).toBe(0);

    /* And a page no key leads to, opened from the list - which is how the
     * report's page was reached: one of twenty a start page leads to, and so
     * not among the few a page's own links name. Read too, because the
     * reading ahead goes on past the pages one step away to the whole board. */
    await expect.poll(async () => {
      const now = await calls();
      const settled = now === before;
      before = now;
      return settled;
    }, { intervals: [500] }).toBe(true);
    await page.evaluate(() => { (window as unknown as { calls: number }).calls = 0; });
    await page.locator(".pagelist__item", { hasText: "Third" }).click();
    await expect.poll(() => shown(page)).toEqual(expected("r"));
    expect(await calls()).toBe(0);
  });

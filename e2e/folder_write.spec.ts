import { expect, test, type Page } from "@playwright/test";
import { chooseDataFolder, fakeFolders, readFolders } from "./folders.js";
import { cells, expectSaid, label, put } from "./diy.js";

/*
 * A folder write the folder moved on from, refused instead of committed.
 *
 * What happened on 2026-12-02: the editor's write of a layout opened its swap
 * file at 23:47:33 and the close did not run until minutes later. Another
 * programme wrote the same layout at 23:50:33 - a household's photo
 * assignments - and the late close put the 23:47 text over it. These run that
 * against e2e/folders.ts's stand-in folder: `e2eWhileOpen` is the other
 * programme, writing while this page's swap file is open.
 */

const SAVED = label("ui.saved");
const ELSEWHERE = "Von draussen";

const banner = (page: Page) => page.locator("#conflict");

async function start(page: Page): Promise<void> {
  await fakeFolders(page);
  await page.goto("./");
  await expect(cells(page)).toHaveCount(6);
  await chooseDataFolder(page);
  await put(page, 0, "Erste");
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });
}

/** The layout file in the stand-in folder, as the editor's next write finds it. */
async function layoutFile(page: Page): Promise<{ text: string; updatedAt: number }> {
  const { files } = await readFolders(page);
  const path = Object.keys(files).find((one) => one.startsWith("Lautstark/vorlaut/layouts/"))!;
  return JSON.parse(files[path]!);
}

/** The next layout write finds the file rewritten under it, once: the key's
 *  word replaced and the stamp three minutes on, as the other programme's was. */
async function somebodyWritesMeanwhile(page: Page): Promise<void> {
  await page.evaluate((elsewhere) => {
    const w = window as { e2eWhileOpen?: (path: string) => void };
    w.e2eWhileOpen = (path) => {
      if (!path.includes("/layouts/")) return;
      delete w.e2eWhileOpen;
      const state = JSON.parse(localStorage.getItem("e2e.folders")!);
      const record = JSON.parse(state.files[path]);
      state.files[path] = JSON.stringify({
        ...record, text: record.text.split("Erste").join(elsewhere), updatedAt: record.updatedAt + 180_000,
      });
      localStorage.setItem("e2e.folders", JSON.stringify(state));
    };
  }, ELSEWHERE);
}

test("a write the folder moved on from is not committed, and the banner says so", async ({ page }) => {
  await start(page);
  await somebodyWritesMeanwhile(page);
  await put(page, 0, "Zweite");

  await expect(banner(page)).toBeVisible();
  await expect(banner(page).locator("#conflictText")).toHaveText(label("ui.conflict_elsewhere"));
  await expect(page.locator("#status")).toHaveText(label("ui.not_saved"));
  // The other programme's file is whole, and the screen still holds the edit.
  expect((await layoutFile(page)).text).toContain(ELSEWHERE);
  expect((await layoutFile(page)).text).not.toContain("Zweite");
  await expectSaid(page, 0, "Zweite");

  // A keystroke after the banner does not go out over it either.
  await put(page, 1, "Dritte");
  await expect(page.locator("#status")).toHaveText(label("ui.save_slow"));
  await expect(page.locator("#status")).toHaveText(label("ui.not_saved"));
  expect((await layoutFile(page)).text).toContain(ELSEWHERE);
});

test("„Neu laden“ after the folder moved on shows the folder's copy", async ({ page }) => {
  await start(page);
  await somebodyWritesMeanwhile(page);
  await put(page, 0, "Zweite");
  await expect(banner(page)).toBeVisible();

  const reloaded = page.waitForEvent("load");
  await banner(page).getByRole("button", { name: label("ui.reload") }).click();
  await reloaded;
  await expect(cells(page)).toHaveCount(6);
  await expectSaid(page, 0, ELSEWHERE);
  await expect(banner(page)).not.toBeVisible();
});

test("„Meinen Stand behalten“ after the folder moved on writes this page's copy over it", async ({ page }) => {
  await start(page);
  await somebodyWritesMeanwhile(page);
  await put(page, 0, "Zweite");
  await expect(banner(page)).toBeVisible();

  await banner(page).getByRole("button", { name: label("ui.keep_mine") }).click();
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });
  await expect(banner(page)).not.toBeVisible();
  expect((await layoutFile(page)).text).toContain("Zweite");
  expect((await layoutFile(page)).text).not.toContain(ELSEWHERE);
});

test("a write that does not come back is said on the status line", async ({ page }) => {
  await page.clock.install();
  await start(page);
  await page.evaluate(() => {
    const w = window as { e2eWhileOpen?: (path: string) => Promise<void>; release?: () => void };
    const held = new Promise<void>((done) => { w.release = done; });
    w.e2eWhileOpen = (path) => (path.includes("/layouts/") ? held : Promise.resolve());
  });
  await put(page, 0, "Zweite");
  /* The line still says the last write's "gespeichert": Fertig saves at once,
     and nothing is said until that save answers. Ten seconds on, it says
     the save is stuck - and a keystroke meanwhile does not cover it up. */
  await page.clock.fastForward(11_000);
  await expect(page.locator("#status")).toHaveText(label("ui.save_slow"));
  await put(page, 1, "Dritte");
  await expect(page.locator("#status")).toHaveText(label("ui.save_slow"));

  await page.evaluate(() => (window as { release?: () => void }).release?.());
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });
});

import { expect, test, type Page } from "@playwright/test";
import {
  chooseDataFolder, either, fakeFolders, readFolders, rememberMetacomFolder, writeFolders,
} from "./folders.js";
import { WORDS as ACCESS } from "@lautstark/sicherung/folder-access";

const NEWER = "From the folder";

/*
 * A folder the browser let go of, said on the page and given back in one press.
 *
 * What happened on 2026-12-02: after a reload Chrome had withdrawn the
 * permission on the folder the boards live in and on the METACOM folder. The
 * page showed the browser's older copy and no pictures, and the only sentence
 * about it was behind the gear. These run that reload against e2e/folders.ts's
 * stand-in folders, with the page's own code - sicherung's Ablage, bildquelle's
 * provider - doing the restoring and the asking.
 */

const notice = (page: Page) => page.locator("#folderAccess");
const rows = (page: Page) => page.locator("#collectionList .collections__item");

async function start(page: Page): Promise<void> {
  await fakeFolders(page);
  await page.goto("./");
  await expect(page.locator("#device .cell")).toHaveCount(6);
}

test("after a reload with both folders withdrawn, one press asks for both and shows the folder's newest state", async ({ page }) => {
  await start(page);
  await chooseDataFolder(page);
  const before = (await rows(page).first().textContent())!.trim();

  /* Another device renamed the Sammlung in the folder while this browser was
     away: the folder is newer than the copy this browser holds. */
  const state = await readFolders(page);
  const file = Object.keys(state.files).find((path) => path.startsWith("Lautstark/vorlaut/sammlungen/"))!;
  const record = JSON.parse(state.files[file]!);
  await writeFolders(page, {
    files: { ...state.files, [file]: JSON.stringify({ ...record, name: NEWER, updatedAt: record.updatedAt + 1000 }) },
  });
  await rememberMetacomFolder(page, "METACOM_9", ["trinken", "essen"]);
  // And the browser, between visits, withdrew access to both.
  await writeFolders(page, { permission: { Lautstark: "prompt", METACOM_9: "prompt" }, asked: [] });
  await page.reload();
  await expect(page.locator("#device .cell")).toHaveCount(6);

  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toContainText(/„Lautstark“ und „METACOM_9“|“Lautstark” and “METACOM_9”/);
  await expect(notice(page)).toContainText(/Bei jedem Besuch zulassen|Allow on every visit/);
  // What is on screen is the browser's older copy.
  await expect(rows(page).first()).toContainText(before);

  const reloaded = page.waitForEvent("load");
  await notice(page).getByRole("button", { name: either(ACCESS.de.allow, ACCESS.en.allow) }).click();
  await reloaded;
  await expect(page.locator("#device .cell")).toHaveCount(6);

  expect((await readFolders(page)).asked).toEqual(["Lautstark", "METACOM_9"]);
  await expect(rows(page).first()).toContainText(NEWER);
  await expect(notice(page)).toHaveCount(0);
});

test("only the METACOM folder withdrawn: the notice names it, and the press brings the pictures back without a reload", async ({ page }) => {
  await start(page);
  await rememberMetacomFolder(page, "METACOM_9", ["trinken", "essen"]);
  await writeFolders(page, { permission: { METACOM_9: "prompt" }, asked: [] });
  await page.reload();
  await expect(page.locator("#device .cell")).toHaveCount(6);

  await expect(notice(page)).toContainText(/„METACOM_9“|“METACOM_9”/);
  await expect(notice(page)).toContainText(/fehlen die Bilder|pictures from the folder are missing/);
  await expect(notice(page)).not.toContainText("Lautstark");

  await page.evaluate(() => { (window as unknown as { stayed: boolean }).stayed = true; });
  await notice(page).getByRole("button", { name: either(ACCESS.de.allow, ACCESS.en.allow) }).click();
  await expect(notice(page)).toHaveCount(0);
  expect((await readFolders(page)).asked).toEqual(["METACOM_9"]);
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
});

test("nothing is said while every folder works", async ({ page }) => {
  await start(page);
  await rememberMetacomFolder(page, "METACOM_9", ["trinken"]);
  await writeFolders(page, { permission: { METACOM_9: "granted" } });
  await page.reload();
  await expect(page.locator("#device .cell")).toHaveCount(6);
  await expect(notice(page)).toHaveCount(0);
});

/*
 * 2026-12-05: the tab had been open for two days when Chrome let go of the
 * METACOM folder, with no reload in between. The pictures went and the notice
 * stayed hidden, because the provider only asked the browser at start. The
 * notice now looks again whenever the page comes back into view.
 */
test("the METACOM folder withdrawn while the page is open: coming back to it shows the notice, and one press brings the pictures back", async ({ page }) => {
  await start(page);
  await rememberMetacomFolder(page, "METACOM_9", ["trinken", "essen"]);
  await writeFolders(page, { permission: { METACOM_9: "granted" }, asked: [] });
  await page.reload();
  await expect(page.locator("#device .cell")).toHaveCount(6);
  await expect(notice(page)).toHaveCount(0);

  // The browser lets go while nobody is looking, and the page is not reloaded.
  await page.evaluate(() => { (window as unknown as { stayed: boolean }).stayed = true; });
  await writeFolders(page, { permission: { METACOM_9: "prompt" } });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  await expect(notice(page)).toContainText(/„METACOM_9“|“METACOM_9”/);
  await expect(notice(page)).toContainText(/fehlen die Bilder|pictures from the folder are missing/);

  await notice(page).getByRole("button", { name: either(ACCESS.de.allow, ACCESS.en.allow) }).click();
  await expect(notice(page)).toHaveCount(0);
  expect((await readFolders(page)).asked).toEqual(["METACOM_9"]);
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
});

import { expect, test, type Page } from "@playwright/test";
import { label, sheet } from "./diy.js";
import { askDeleteCollection, openSettings, pickPageMenu } from "./sheets.js";

/* Back and Forward (adr/0029).
 *
 * Everything here is driven through the browser's own history rather than by
 * calling anything of the page's, because what is being asked is what the
 * browser believes: how many entries there are, what each is called, and which
 * one a press lands on.
 */

test.beforeEach(async ({ page }) => {
  // A new Sammlung fetches its start key's picture, and a sheet searches for
  // one. None of this is about pictures.
  await page.route(/arasaac\.org/, (route) => route.fulfill({ json: [] }));
});

const row = (page: Page, name: string) => page.locator("#collectionList .collections__item")
  .filter({ has: page.locator(".collections__name", { hasText: new RegExp(`^${name}$`) }) });
const pageRow = (page: Page, name: string) => page.locator(".pagelist__item", { hasText: name });

/** Standing on this page, with the address and the tab saying so too. */
async function on(page: Page, name: string) {
  await expect(page.locator("#appPageName")).toHaveValue(name);
  await expect(page).toHaveTitle(`${name} – vorlaut`);
  const id = await pageRow(page, name).getAttribute("data-page");
  await expect(page).toHaveURL(new RegExp(`#/[^/]+/${id}$`));
}

const back = (page: Page) => page.evaluate(() => history.back());
const forward = (page: Page) => page.evaluate(() => history.forward());

async function name(page: Page, field: string, said: string) {
  await page.locator(field).fill(said);
  await page.locator(field).blur();
}

async function newCollection(page: Page, target: "app" | "diy", said: string) {
  await page.locator("#collectionNew").click();
  const asked = sheet(page, "ui.collection_target");
  await asked.locator("button.choice")
    .filter({ has: page.locator("strong", { hasText: label(`ui.collection_target_${target}`) }) })
    .click();
  await asked.locator("button", { hasText: label("ui.collection_create") }).click();
  await expect(page.locator("#collectionName")).toBeFocused();
  await name(page, "#collectionName", said);
  await expect(row(page, said)).toHaveClass(/active/);
}

async function newPage(page: Page, said: string) {
  await page.locator(".pagelist__new").click();
  await expect(page.locator("#appPageName")).toBeFocused();
  await name(page, "#appPageName", said);
  await on(page, said);
}

/** A tablet Sammlung called Kitchen: Start, then Food, then Drinks. */
async function kitchen(page: Page) {
  await page.goto("./");
  await expect(page.locator("#collectionList .collections__item--active")).toBeVisible();
  await newCollection(page, "app", "Kitchen");
  await name(page, "#appPageName", "Start");
  await newPage(page, "Food");
  await newPage(page, "Drinks");
}

test("Back and Forward walk the pages, and add nothing on the way", async ({ page }) => {
  await kitchen(page);
  const entries = await page.evaluate(() => history.length);

  await back(page);
  await on(page, "Food");
  await back(page);
  await on(page, "Start");
  await forward(page);
  await on(page, "Food");
  await forward(page);
  await on(page, "Drinks");
  expect(await page.evaluate(() => history.length)).toBe(entries);

  // The page already on screen is not a change of page.
  await pageRow(page, "Drinks").click();
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("following a key is an entry like any other", async ({ page }) => {
  await kitchen(page);
  await pageRow(page, "Start").click();
  await page.locator("#appGrid .cell").nth(1).locator(".cell__open").click();
  const box = sheet(page, "ui.app_button_title");
  await box.locator("#appLabel").fill("eat");
  await page.locator("#appDoes").click();
  await page.getByRole("menuitemradio", { name: label("ui.app_does_goto") }).click();
  await page.locator("#appGoto").click();
  await page.getByRole("menuitemradio", { name: "Food", exact: true }).click();
  await box.locator("button", { hasText: label("ui.done") }).click();
  await expect(box).toBeHidden();

  await page.locator("#appGrid .cell__follow").click();
  await on(page, "Food");
  await back(page);
  await on(page, "Start");
  // The key that was made in between is still there: Back undoes nothing.
  await expect(page.locator("#appGrid .cell__follow")).toHaveCount(1);
  await back(page);
  await on(page, "Drinks");
});

test("Back crosses from one Sammlung into another, and a talker has no page", async ({ page }) => {
  await kitchen(page);
  await newCollection(page, "diy", "Nursery");
  await expect(page).toHaveTitle("Nursery – vorlaut");
  await expect(page).toHaveURL(/#\/[^/]+$/);

  await back(page);
  await on(page, "Drinks");
  await expect(row(page, "Kitchen")).toHaveClass(/active/);
  await forward(page);
  await expect(row(page, "Nursery")).toHaveClass(/active/);
  await expect(page.locator("#device .cell")).toHaveCount(6);
});

test("presses quicker than a Sammlung loads end where the browser is", async ({ page }) => {
  await kitchen(page);
  await newCollection(page, "diy", "Nursery");
  // Each once the browser has moved and none waiting for the page to have.
  await page.evaluate(async () => {
    const go = (by: number) => new Promise<void>((done) => {
      window.addEventListener("popstate", () => done(), { once: true });
      history.go(by);
    });
    await go(-1); await go(1); await go(-1); await go(-1);
  });
  await on(page, "Food");
  await forward(page);
  await on(page, "Drinks");
  await forward(page);
  await expect(row(page, "Nursery")).toHaveClass(/active/);
});

test("a reload lands on the same page of the same Sammlung", async ({ page }) => {
  await kitchen(page);
  await back(page);
  await on(page, "Food");
  await page.waitForTimeout(1200); // the save's debounce
  await page.reload();
  await on(page, "Food");
  await expect(row(page, "Kitchen")).toHaveClass(/active/);
  await back(page);
  await on(page, "Start");
});

test("an entry for a deleted page goes to the start page and on from there", async ({ page }) => {
  await kitchen(page);
  await back(page);
  await on(page, "Food");
  await forward(page);
  await on(page, "Drinks");
  await pickPageMenu(page, "ui.app_page_delete");
  await page.locator("dialog[open] button", { hasText: label("ui.app_page_delete_go") }).click();
  await on(page, "Start");

  // Where the delete landed, then the entry of the page that went: both are
  // the start page now, and the one before them is still what it was.
  await back(page);
  await on(page, "Start");
  await back(page);
  await on(page, "Food");
});

test("an address whose page is gone is corrected to the start page", async ({ page }) => {
  await kitchen(page);
  await page.evaluate(() => {
    location.hash = location.hash.replace(/[^/]+$/, "gone");
  });
  await on(page, "Start");
  await back(page);
  await on(page, "Drinks");
});

test("an entry for a deleted Sammlung leaves the open one, and Back gets past it", async ({ page }) => {
  await kitchen(page);
  await newCollection(page, "app", "Garden");
  await name(page, "#appPageName", "Beds");
  await askDeleteCollection(page);
  await page.locator("dialog[open]").last().locator("button.destructive").click();
  await expect(row(page, "Garden")).toHaveCount(0);
  await row(page, "Kitchen").click();
  await on(page, "Start");

  // Garden's entry: nothing to open, so the page stays and the address says so.
  const entries = await page.evaluate(() => history.length);
  let presses = 0;
  while (await page.locator("#appPageName").inputValue() !== "Drinks" && presses < 4) {
    await back(page);
    presses += 1;
    await page.waitForTimeout(300);
  }
  await on(page, "Drinks");
  expect(await page.evaluate(() => history.length)).toBe(entries);

  // And opened from outside, the one that was open last.
  await page.goto("about:blank");
  await page.goto("./#/gone/gone");
  await expect(row(page, "Kitchen")).toHaveClass(/active/);
  await on(page, "Start");
});

test("Back closes an open sheet first, and what was typed in it is gone", async ({ page }) => {
  await kitchen(page);
  await page.locator("#appGrid .cell").nth(1).locator(".cell__open").click();
  const box = sheet(page, "ui.app_button_title");
  await box.locator("#appLabel").fill("discarded");
  await back(page);
  await expect(box).toBeHidden();
  await on(page, "Drinks");
  await expect(page.locator("#appGrid")).not.toContainText("discarded");
  await back(page);
  await on(page, "Food");
});

test("a question over a sheet closes before the sheet does", async ({ page }) => {
  await kitchen(page);
  await openSettings(page);
  await page.evaluate(() => {
    // Any dialog at all: the page watches for them rather than being told.
    const asked = document.createElement("dialog");
    asked.id = "asked";
    document.body.append(asked);
    asked.showModal();
  });
  await back(page);
  await expect(page.locator("#asked")).toBeHidden();
  await expect(page.locator("#voices")).toBeVisible();
  await back(page);
  await expect(page.locator("#voices")).toBeHidden();
  await on(page, "Drinks");
  await back(page);
  await on(page, "Food");
});

test("a sheet closed by hand leaves no press of Back that does nothing", async ({ page }) => {
  await kitchen(page);
  for (let i = 0; i < 2; i += 1) {
    await openSettings(page);
    await page.locator("#voiceClose").click();
    await expect(page.locator("#voices")).toBeHidden();
  }
  await page.waitForTimeout(200);
  await back(page);
  await on(page, "Food");
});

test("a reload right after a sheet closes is not cancelled, and Back still works", async ({ page }) => {
  await kitchen(page);
  await page.waitForTimeout(1200); // the save's debounce
  await openSettings(page);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#voiceClose")!.click();
    setTimeout(() => location.reload());
  });
  await page.waitForEvent("load");
  await on(page, "Drinks");
  await back(page);
  await on(page, "Food");
});

test("a question closed by hand, then Back: the sheet under it closes", async ({ page }) => {
  await kitchen(page);
  await askDeleteCollection(page);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await openSettings(page);
  await page.evaluate(() => {
    const asked = document.createElement("dialog");
    document.body.append(asked);
    asked.showModal();
  });
  await page.keyboard.press("Escape");
  await expect(page.locator("#voices")).toBeVisible();
  await back(page);
  await expect(page.locator("#voices")).toBeHidden();
  await on(page, "Drinks");
  await back(page);
  await on(page, "Food");
});

test("a sheet on the very first entry closes rather than leaving the site", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("#collectionList .collections__item--active")).toBeVisible();
  await openSettings(page);
  await back(page);
  await expect(page.locator("#voices")).toBeHidden();
  await expect(page.locator("#device .cell")).toHaveCount(6);
});

test("the title follows a rename, of a page and of a talker Sammlung", async ({ page }) => {
  await kitchen(page);
  await page.locator("#appPageName").fill("Juice");
  await expect(page).toHaveTitle("Juice – vorlaut");
  await newCollection(page, "diy", "Nursery");
  await name(page, "#collectionName", "Bedroom");
  await expect(page).toHaveTitle("Bedroom – vorlaut");
});

test("a name still being typed is kept, by the Sammlung it was typed for", async ({ page }) => {
  await kitchen(page);
  await newCollection(page, "diy", "Nursery");
  await page.locator("#collectionName").fill("Bedroom");
  // At once, with the caret still in the field.
  await back(page);
  await on(page, "Drinks");
  await expect(page.locator("#collectionName")).toHaveValue("Kitchen");
  await expect(row(page, "Bedroom")).toHaveCount(1);

  await page.locator("#appPageName").fill("Juice");
  await back(page);
  await on(page, "Food");
  await expect(pageRow(page, "Juice")).toHaveCount(1);
});

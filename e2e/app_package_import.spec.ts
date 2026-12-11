import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { buildAppPackage, packageBytes } from "../src/data/app_package.js";
import type { AppLayout } from "../src/core/types.js";

/* A vorlaut-App file through the import door.
 *
 * tests/unit/app_package_read.test.ts holds the mapping. This holds the door:
 * that the file reaches app_package_read.ts at all, rather than the talker's
 * reader, which takes every .obz it is handed and refuses this one for having
 * more than five keys on a page.
 */

const layout: AppLayout = {
  target: "app",
  grid: { rows: 2, columns: 4 },
  home: "p-start",
  firstColumn: [{ id: "f1", row: 0, col: 0, label: "I", vocalization: "", symbol: "",
                  wordClass: "", act: { kind: "append" } }],
  pages: [
    { id: "p-start", name: "Start", buttons: [
      { id: "k1", row: 0, col: 1, label: "apple", vocalization: "", symbol: "",
        wordClass: "", act: { kind: "append" } },
      { id: "k2", row: 0, col: 2, label: "food", vocalization: "", symbol: "",
        wordClass: "", act: { kind: "goto", page: "p-food" } },
    ] },
    { id: "p-food", name: "Food", buttons: [
      { id: "k3", row: 1, col: 3, label: "more", vocalization: "", symbol: "",
        wordClass: "", act: { kind: "append" } },
    ] },
  ],
};

test("a file for the vorlaut-App comes back in as a Raster Sammlung", async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
  await page.goto("./");
  const bytes = await packageBytes(buildAppPackage({
    collection: { id: "1f0a5c2e-0000-4000-8000-0000000000aa", name: "Tablet", updatedAt: 0 },
    layout, images: new Map(), sounds: new Map(), voice: "",
  }));
  const file = test.info().outputPath("Tablet-app.zip");
  writeFileSync(file, bytes);
  await page.locator("#boardFile").setInputFiles(file);

  await expect(page.locator("#appGrid .cell")).toHaveCount(8);
  await expect(page.locator("#appGrid")).toContainText("apple");
  await expect(page.locator("#appGrid")).toContainText("I");
  // Both pages, the first of them the Startseite, and the link between them
  // pointing at the page it pointed at before.
  await expect(page.getByRole("option", { name: /^⌂ Start/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /^Food/ })).toBeVisible();
  await expect(page.locator("#appGrid").getByRole("button", { name: /Food/ })).toBeVisible();
});

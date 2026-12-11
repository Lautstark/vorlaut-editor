import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzip } from "./obz.js";
import { GRID, LANGUAGES, TEXTS } from "../src/core/boot_data.js";
import { expectSaid, put, within } from "./diy.js";
import {
  exportForTalker, openCollectionSettings, openPanel, pickFromMenu,
} from "./sheets.js";

/* Several Sammlungen in one browser: making them, switching, copying, deleting.
 *
 * happy.spec.ts asks whether somebody can make a collection. This asks whether they
 * can keep more than one - one per child, one per room - and tell them apart
 * afterwards. The failure it is really here for is the quiet one: switching
 * collection and finding the other collection's sentences, or an edit landing in the
 * collection that is not on screen. Both would look like the page having lost work,
 * and neither raises anything.
 *
 * The confirm dialog is checked here rather than only in the unit suite for a
 * reason worth writing down: it is a native <dialog>, and native dialog
 * behaviour is exactly what a non-browser host gets wrong. This suite runs the
 * built page in a real Chromium, which is the only place the answer counts.
 */

/** A label in whichever language the runner's browser picked, from the same
 *  table the page reads - asserting a literal here would pass on a German
 *  machine and fail in CI, or the other way round. */
const label = (key: string, params: Record<string, string | number> = {}) => {
  const one = (language: string) => {
    let text = (TEXTS as Record<string, Record<string, string>>)[language]![key]!;
    for (const name in params) text = text.split(`{${name}}`).join(String(params[name]));
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  };
  return new RegExp(`^(${LANGUAGES.map(one).join("|")})$`);
};

const SAVED = label("ui.saved");

const rows = (page: Page) => page.locator("#collectionList .collections__item");

/** The row of whichever Sammlung is open.
 *
 *  The modifier is put on it by the paint that draws the list, which is what
 *  makes it worth a locator of its own: switchTo() below waits on it because it
 *  is the last thing that paint does, and openCollection() waits on it for the
 *  same reason.
 *
 *  Spelled out in full rather than as `.active`, which is what this was written
 *  as first and matched nothing at all: the class is the package's
 *  `collections__item--active`, and switchTo()'s `toHaveClass(/active/)` reads
 *  as the short name only because a regex matches a substring. */
const openRow = (page: Page) =>
  page.locator("#collectionList .collections__item--active");

/** The device language of whichever Sammlung is open, out of the database
 *  rather than off the screen. The same read e2e/language.spec.ts makes, and
 *  for the same reason: the layout is where this field has to end up for a
 *  flashed talker to show its menu in it. */
const inTheLayout = (page: Page) =>
  page.evaluate(() => new Promise<string | null>((resolve) => {
    const open = indexedDB.open("vorlaut");
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const tx = open.result.transaction(["marks", "layouts"], "readonly");
      const current = tx.objectStore("marks").get("current");
      current.onerror = () => resolve(null);
      current.onsuccess = () => {
        const got = tx.objectStore("layouts").get(current.result as string);
        got.onerror = () => resolve(null);
        got.onsuccess = () => {
          try {
            resolve(JSON.parse((got.result as { text: string }).text).language ?? null);
          } catch {
            resolve(null);
          }
        };
      };
    };
  }));

/** The default name, in whichever language the runner's browser picked.
 *
 *  The date is left as a pattern rather than formatted here: the page writes it
 *  in the page's language, so a literal would be asserting the runner's locale
 *  twice - once through the table and once through the separators, which are
 *  dots in German and slashes in English. What is being tested is that a new
 *  Sammlung is named for the day, not how a browser punctuates one. */
const namedForToday = () => new RegExp(
  `^(${LANGUAGES.map((l) =>
    (TEXTS as Record<string, Record<string, string>>)[l]["ui.collection_default"]!
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace("\\{date\\}", "[\\d./]+")).join("|")})$`);

/** A row by the name on it, which is what a person clicks. Positions move under
 *  this suite now - every write reorders the list - so nothing here addresses a
 *  Sammlung by its index.
 *
 *  Matched against the name span exactly, not as a substring of the row: the
 *  row also carries a count, so a substring match on the whole row would be
 *  comparing a name against a name and a number. */
const row = (page: Page, name: string) =>
  rows(page).filter({
    has: page.locator(".collections__name", {
      hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    }),
  });

/** Puts a collection on screen and waits until it is actually the one on screen.
 *
 * A row's press starts an async errand - write what is open, switch, re-read,
 * redraw - and the click returns long before it. The row gaining `active` is
 * the last thing that errand does, so it is the one honest signal that the
 * switch is over. Waiting on the collection's *content* instead is the trap: two
 * empty collections look identical, so an assertion that the key is empty passes
 * before the switch as happily as after it, and everything typed next lands in
 * the collection that is on its way out. That cost an afternoon. */
async function switchTo(page: Page, name: string) {
  await row(page, name).click();
  await expect(row(page, name)).toHaveClass(/active/);
}

/** The page, open and finished booting - which is later than the board being
 *  drawn, and the gap between the two is not small.
 *
 * The six cells say the editor came up. They say nothing about the sidebar, and
 * on a first visit the sidebar cannot be drawn yet: app.ts paints the list once
 * before the layout exists - out of a registry that is still empty, because the
 * Sammlung this browser will open is the one ensureCollection() is about to
 * make - and again at the foot of the boot chain, after load(). Only the second
 * paint puts a row in the list, and load() is what draws the board. So there is
 * a window, measured at up to 270ms with the CPU throttled, where the board is
 * on screen over an empty list.
 *
 * Two tests failed intermittently in that window - :495 and :627 as they stood
 * on 2026-09-17/18 - and neither failed anywhere near it. newCollection() below
 * takes its baseline with `.count()`, which is the one read in Playwright that
 * does not retry: a baseline taken inside the window is 0, and the assertion
 * after the create then expects one row and finds two, the boot's Sammlung and
 * the one just made. `Expected 1, Received 2` where the test seeded one
 * Sammlung reads exactly like another test's collection arriving in this one's
 * database, which is what it was first taken for. It was not: every test gets
 * its own BrowserContext and so its own IndexedDB, and nothing here was ever
 * shared. The count was right and the baseline was early.
 *
 * Waiting on the open row rather than on a row count, so this helper does not
 * restate the claim that a first visit has exactly one Sammlung - that is
 * :579's, and a helper holding a copy of it would fail twenty tests for a
 * change that belongs to one. e2e/mobile.spec.ts's boot() has waited on the
 * list rather than on the board since it was written, for the same reason.
 */
async function openCollection(page: Page) {
  await page.goto("./");
  await expect(page.locator("#device .cell")).toHaveCount(6);
  await expect(openRow(page)).toBeVisible();
}

/** Makes a Sammlung and gives it a name, the way somebody does: the field in
 *  the work head IS the rename, and it lands on blur.
 *
 *  The new one is at the top, not the bottom: the list is ordered by what was
 *  written last, and making one is a write. */
async function newCollection(page: Page, name: string) {
  const before = await rows(page).count();
  await page.locator("#collectionNew").click();
  /* Which editor it is for, asked once and never again. Nothing is written
   * until it is answered - dismissing this makes no Sammlung at all - so this
   * is part of making one rather than a step after it.
   *
   * The talker, because that is what everything below this helper is about.
   * The tablet's own path is e2e/editor_app.spec.ts. */
  const asked = page.locator("dialog[open]")
    .filter({ has: page.getByRole("heading", { name: label("ui.collection_target") }) });
  await expect(asked).toBeVisible();
  await asked.locator("button.choice")
    .filter({ has: page.locator("strong", { hasText: label("ui.collection_target_diy") }) })
    .click();
  // The choice selects; the footer makes it. Two presses because the tablet
  // has a second question inside this one - how big a page is - and a choice
  // that made the Sammlung on the way past would ask it too late.
  await asked.locator("button", { hasText: label("ui.collection_create") }).click();
  await expect(rows(page)).toHaveCount(before + 1);
  /* The row appearing is not the end of the errand - making a Sammlung writes,
   * switches, re-reads, redraws, and only then puts the caret in the name.
   * Typing before that last step raced the repaint that follows it. Focus is
   * the signal because it is deliberately the last thing create() does, for
   * the same reason it does it at all: the name it invented is a suggestion to
   * type over. */
  await expect(page.locator("#collectionName")).toBeFocused();
  await page.locator("#collectionName").fill(name);
  await page.locator("#collectionName").blur();
  // That it is in the list, not where in the list: the order is last-written
  // first and two writes inside one millisecond sort by nothing, so asserting a
  // position here would be asserting the clock. Ordering has its own test.
  await expect(row(page, name)).toHaveCount(1);
}

/* --- what the ⋯ holds about one Sammlung ---------------------------------- */

/** The languages by their own names, which is what both language controls
 *  offer - "Deutsch" stays "Deutsch" whatever the page is set to. */
const OWN_NAME: Record<string, string> = { de: "Deutsch", en: "English" };

/** Makes one of whichever target and stops on the dialog, unanswered. */
async function askTarget(page: Page, target: "diy" | "app") {
  await page.locator("#collectionNew").click();
  const asked = page.locator("dialog[open]")
    .filter({ has: page.getByRole("heading", { name: label("ui.collection_target") }) });
  await expect(asked).toBeVisible();
  await asked.locator("button.choice")
    .filter({ has: page.locator("strong",
                                { hasText: label(`ui.collection_target_${target}`) }) })
    .click();
  return asked;
}

/* The two target-conditional questions, and that each is asked of exactly one
 * target.
 *
 * Both halves matter and one of them was silently broken: .sizeask carries
 * `display: grid`, which is an author rule and beats the user agent's
 * [hidden], so setting .hidden on the grid question did nothing at all and it
 * sat under the talker choice offering to size a board with no grid. Asserting
 * visibility rather than the attribute is what catches that - the attribute
 * was correct the whole time.
 */
test("the create dialog asks the talker about a language and the tablet about a grid",
  async ({ page }) => {
    await openCollection(page);

    const forDiy = await askTarget(page, "diy");
    const lang = forDiy.locator("#collectionNewLangLabel");
    await expect(lang).toBeVisible();
    await expect(forDiy.getByRole("group", { name: label("ui.app_grid_size") }))
      .toBeHidden();

    // The same dialog, the other choice: the two swap over rather than adding
    // up, because they are answers to different questions about different
    // hardware.
    await forDiy.locator("button.choice")
      .filter({ has: page.locator("strong",
                                  { hasText: label("ui.collection_target_app") }) })
      .click();
    await expect(lang).toBeHidden();
    await expect(forDiy.getByRole("group", { name: label("ui.app_grid_size") }))
      .toBeVisible();
  });

/* The answer is carried into the Sammlung, which is the half a hidden control
 * cannot prove. It is pre-filled from the page's language, so this changes it
 * to the other one - a guess that happened to be right would pass with the
 * field wired to nothing at all. */
test("the language chosen while making a talker Sammlung is the one it keeps",
  async ({ page }) => {
    await openCollection(page);
    const asked = await askTarget(page, "diy");

    const page_language = await page.evaluate(() => document.documentElement.lang);
    const other = page_language === "de" ? "en" : "de";
    await asked.locator("#collectionNewLangLabel + .menu-anchor button").click();
    await page.getByRole("menuitemradio", { name: OWN_NAME[other], exact: true }).click();
    await asked.locator("button", { hasText: label("ui.collection_create") }).click();
    await expect(page.locator("#collectionName")).toBeFocused();

    // Read off the stored layout rather than off the control that set it: a
    // field that only paints itself is a field wired to nothing.
    await expect.poll(() => inTheLayout(page)).toBe(other);

    // And the sheet behind the ⋯ says the same thing, which is where somebody
    // would go to change it afterwards.
    await openCollectionSettings(page);
    await openPanel(page, "#collectionLanguagePanel");
    await expect(page.locator("#collectionLangPick")).toHaveText(OWN_NAME[other]);
  });

/* Which panels a Sammlung's own sheet has, by target.
 *
 * Two of the three are one target's alone, and they are the same panel in the
 * same place: the one thing this kind of Sammlung is set to that the other
 * kind has no answer for. The language is the talker's - on a tablet package
 * localeFor() reads the locale off the chosen voice first, so the field is
 * nearly vestigial there and offering it would be a control with nothing
 * downstream of it. The grid is the tablet's, and a talker has no grid at all.
 * The voice is both targets' - it is what every recording is spoken with
 * either way - so it is last on both, and whichever panel is first is the one
 * that is open on arrival.
 */
test("the Sammlung's sheet asks each target what only it can answer",
  async ({ page }) => {
    await openCollection(page);
    await openCollectionSettings(page);
    await expect(page.locator("#collectionLanguagePanel")).toBeVisible();
    await expect(page.locator("#collectionLanguagePanel")).toHaveAttribute("open", "");
    // No grid on a talker: editor-diy registers no panel, and an empty one is
    // hidden rather than drawn with nothing in it.
    await expect(page.locator("#collectionEditorPanel")).toBeHidden();
    await expect(page.locator("#voicePanel")).toBeVisible();
    await page.locator("#collectionSheetClose").click();

    const asked = await askTarget(page, "app");
    await asked.locator("button", { hasText: label("ui.collection_create") }).click();
    await expect(page.locator("#collectionName")).toBeFocused();

    await openCollectionSettings(page);
    await expect(page.locator("#collectionLanguagePanel")).toBeHidden();
    // The grid in its place, open on arrival for the same reason, and saying
    // in its heading what it is set to.
    await expect(page.locator("#collectionEditorPanel")).toBeVisible();
    await expect(page.locator("#collectionEditorPanel")).toHaveAttribute("open", "");
    await expect(page.locator("#collectionEditorPanel > summary > .section")).toHaveText(label("ui.app_grid"));
    await expect(page.locator("#collectionEditorState")).toHaveText(/^3 . 5$/);
    // And the voice is still asked, which is what makes it a sheet rather than
    // an empty one.
    await expect(page.locator("#voicePanel")).toBeVisible();
  });

/* What the ⋯ offers: what the Sammlung is set to, then its delete - for
 * every Ziel alike. The export is the button beside it, in the work head's
 * third slot (conventions.md §3.3, adr/0028), so it is asserted to be there
 * and not in here. */
test("the ⋯ holds this Sammlung's settings and its delete, the export sits beside it",
  async ({ page }) => {
    await openCollection(page);
    await expect(page.locator("#collectionExport")).toHaveText(label("ui.collection_export_button"));
    await page.locator("#collectionMenu").click();
    const entries = page.locator('[role="menuitem"]');
    await expect(entries).toHaveText([
      label("ui.collection_settings"),
      label("ui.collection_delete"),
    ]);
    await page.keyboard.press("Escape");

    const asked = await askTarget(page, "app");
    await asked.locator("button", { hasText: label("ui.collection_create") }).click();
    await expect(page.locator("#collectionName")).toBeFocused();

    await page.locator("#collectionMenu").click();
    await expect(entries).toHaveText([
      label("ui.collection_settings"), label("ui.collection_delete"),
    ]);
  });

/* One entry, the Sammlung's own export in front of it, and a dismissal that
 * costs nothing.
 *
 * **The lead is the half that changed.** This sheet used to open by asking
 * what the file was for, over three equal cards - a question every Sammlung
 * had already answered when it was made, so somebody with a five-key Sammlung
 * was asked every time whether the file was for a tablet. What is asserted is
 * that the talker's export is the one card standing on its own, and that what
 * is left is behind a fold that starts closed: reachable, and not in the way.
 *
 * There is one card in that fold now rather than two. The document export -
 * ui.collection_export_for_other, obf.ts's file of references for other AAC
 * software - was dropped from the sheet, and the count in the fold is asserted
 * rather than only the name, because a card coming back is exactly the kind of
 * change nobody would notice in a check that looked for one card and stopped.
 *
 * The dismissal is the half that must not change. A dialog that has already
 * done something by the time somebody declines it is the defect this product
 * got wrong twice in one day, and the fix is never to take the dialog away -
 * so what is asserted is that the ✕ leaves no file, no sheet and nothing in
 * the status line. What the cards actually write is asserted where the bytes
 * are: app_package.spec.ts opens both of them and compares what comes out.
 */
test("the export entry leads with the talker, and takes no for an answer",
  async ({ page }) => {
    await openCollection(page);
    await page.locator("#collectionExport").click();

    const choice = page.locator("dialog.sheet--choices");
    await expect(choice).toBeVisible();
    const fold = choice.locator("details.panel");

    // The device this Sammlung is for leads, with what the file becomes there,
    // what the talker asks before it is written, and one button.
    await expect(choice.locator("#exportFor")).toHaveText(label("ui.collection_export_for_talker"));
    await expect(choice.locator("#exportFor + .note")).toHaveText(label("ui.collection_export_for_talker_note"));
    await expect(choice.locator(".export__options .lbl")).toHaveText(label("ui.talker_sleep"));
    await expect(choice.locator('input[name="talkerSleep"][value="600"]')).toBeChecked();
    await expect(choice.locator("#exportLead")).toHaveText(label("ui.export_go"));

    /* The app package, alone in the fold and still folded. The document
       export was the second card in here and was dropped; what is asserted is
       the count as well as the name, because a fold that quietly grew a second
       card back would still pass a check that only looked for this one. */
    expect(await fold.getAttribute("open")).toBeNull();
    await fold.locator("> summary").click();
    await expect(fold.locator("button.choice strong")).toHaveText([
      label("ui.collection_export_for_app"),
    ]);
    await expect(fold.locator("button.choice span")).toHaveText([
      label("ui.collection_export_for_app_note"),
      // And what a talker Sammlung becomes on the way, said before the press.
      label("ui.collection_export_loses_talker_app"),
    ]);

    // Nothing has been written and nothing said: the presses are the cards,
    // and opening the fold is not one of them.
    await expect(page.locator("#status"))
      .not.toContainText(within("ui.collection_exported_device"));

    let downloaded = false;
    page.on("download", () => { downloaded = true; });
    await choice.getByRole("button", { name: label("ui.close") }).click();
    await expect(choice).toBeHidden();
    // No second sheet came up behind it, which is what a card would have
    // opened, and no file went anywhere.
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(downloaded).toBe(false);
  });

/* The name on the file, which is the one thing about an export somebody sees
 * before they open it.
 *
 * A Sammlung called "MetaTalkDE 3x5 (haeufige Woerter)" - typed with the
 * umlauts, the way somebody actually types it - used to arrive as
 * `MetaTalkDE_3x5_h_ufige_W_rter_.obz`, because the exports were named by
 * data/store.ts's safeName() and that is an object-store key's rule: it maps
 * every letter it cannot keep to `_`, so a key survives a round trip through a
 * Sicherung spelling itself exactly as it went in. A file name has no round
 * trip and does have a reader. shell/filename.ts is the reader's half, and
 * tests/unit/download_name.test.ts is where the rule itself is held.
 *
 * Here rather than only there because the two halves being right separately is
 * not the claim - the claim is that it is this one the export reaches for, and
 * the seam between them is an import in collections.ts that nothing else would
 * notice going back.
 *
 * The talker's export, because it is the one this Sammlung is for and because
 * a Sammlung with nothing typed into it has no sentence to speak - so the file
 * arrives without a voice, a network or a wait. It used to be the document
 * export, which was cheaper still and is no longer a door.
 *
 * The doors share one fileStem(), which is deliberate: exchange/SPEC.md 5.2
 * keeps the writers apart, and what the file is called is not one of the
 * things they are allowed to differ about. The package's own `-app.zip` is
 * held in e2e/editor_app.spec.ts, on the extension rather than the stem.
 */
test("the exported file spells the Sammlung's name out rather than punching holes in it",
  async ({ page }) => {
    await openCollection(page);
    await page.locator("#collectionName").fill("MetaTalkDE 3x5 (häufige Wörter)");
    await page.locator("#collectionName").blur();
    // The rename lands on a debounce and the sidebar is the last thing it
    // touches, so the row carrying the new name is the signal that the export
    // below has something to be named after.
    await expect(row(page, "MetaTalkDE 3x5 (häufige Wörter)")).toHaveCount(1);

    const download = await exportForTalker(page);
    // The trailing `_` is the closing bracket, and it was there before: what
    // was wrong was the two words with holes in them, not every wart in the
    // name.
    expect(download.suggestedFilename())
      .toBe("MetaTalkDE_3x5_haeufige_Woerter_-device.obz");
  });

/* "Einschlafen nach": what the five-key talker's export asks (adr/0028). The
 * device has always read the field; the editor had no control for it, so
 * every Sammlung went out at the default. Asserted where it lands - the root
 * board of the talker's .obz - and as kept by the Sammlung for the next time. */
test("how long the talker waits before it sleeps is asked in its export, and reaches the file",
  async ({ page }) => {
    await openCollection(page);
    await page.locator("#collectionExport").click();
    const choice = page.locator("dialog.sheet--choices");
    await choice.locator('input[name="talkerSleep"][value="1800"]').check();
    await choice.getByRole("button", { name: label("ui.close") }).click();

    const download = await exportForTalker(page);
    const members = unzip(new Uint8Array(readFileSync((await download.path())!)));
    const timeouts = [...members.values()]
      .filter((one) => one.name.endsWith(".obf"))
      .map((one) => JSON.parse(new TextDecoder().decode(one.data)).ext_vorlaut_sleep_timeout_seconds)
      .filter((value) => value !== undefined);
    expect(timeouts).toEqual([1800]);

    await page.locator("#collectionExport").click();
    await expect(choice.locator('input[name="talkerSleep"][value="1800"]')).toBeChecked();
  });

/* One scrolling area in the settings sheet, and only one.
 *
 * The voice list used to be a box of its own - 340px of `overflow: auto` inside
 * a body that is about 460px - on the argument that a personal Azure key brings
 * hundreds of rows. The argument was true and the box was still wrong:
 * @lautstark/design says of this very sheet that "two of them nested is a way
 * to lose the Save button without noticing it is there", and that is what
 * happened. A wheel gesture latches to whatever is under the pointer for its
 * whole run, so with the pointer over the voices the sheet did not move at all
 * and the button at the foot of the panel below could not be reached.
 *
 * Asserted by counting scrollers rather than by driving a wheel, because the
 * latching is the browser's and not ours - what we control is whether there is
 * a second box for it to latch onto.
 *
 * The talker's Sammlung, which is what openCollection() opens, because the
 * voice panel is on both sheets and it is the voice panel that had the box.
 */
test("the settings sheet has one scrolling area, not two", async ({ page }) => {
  await openCollection(page);
  await openCollectionSettings(page);

  const inner = await page.locator("dialog.sheet[open] > .body").evaluate((body) =>
    [...body.querySelectorAll("*")]
      .filter((one) => one.scrollHeight > one.clientHeight + 2)
      .map((one) => one.tagName + "." + String(one.className)));
  expect(inner).toEqual([]);

});

/* The build is an act on one Sammlung, so it is in the ⋯ beside the name of
 * the one it would build - not in Einstellungen, which is about this browser.
 * Where it lands is e2e/build.spec.ts's; that it is not left behind in the
 * settings sheet is this one's. */
test("the settings sheet has no per-Sammlung control left in it", async ({ page }) => {
  await openCollection(page);
  await page.locator("#settingsLink").click();
  await expect(page.locator("#voices")).toBeVisible();
  for (const gone of ["#voicePanel", "#collectionLanguagePanel",
                      "#collectionEditorPanel", "#buildExport"]) {
    await expect(page.locator(`#voices ${gone}`)).toHaveCount(0);
  }
});

/* The one fact the row was missing.
 *
 * A count means *sets* on the talker and *buttons* on a tablet, so 5 and 78 sat
 * in one column of tabular figures as if they were comparable, and two
 * Sammlungen for two different devices were indistinguishable until one of them
 * was opened.
 *
 * Both halves are asserted, and the second is the one that matters: a test that
 * only checks the talker passes just as well against a line that says
 * "DIY-Talker" on every row. conventions.md §1.5's entry is the argument - a
 * rule with two halves needs a test with two halves.
 *
 * The count is still there beside it. §1.8 keeps it and §1.7 asks the delete
 * question with it, so this line was added to the row and did not replace
 * anything; asserting the count here is what would catch a later change that
 * quietly traded one for the other. */
test("a row says which device it is for, and a tablet row says its grid",
  async ({ page }) => {
    await openCollection(page);
    await newCollection(page, "Morgens");

    const talker = row(page, "Morgens");
    await expect(talker.locator(".collections__sub"))
      .toHaveText(label("ui.collection_row_diy"));
    await expect(talker.locator(".collections__count")).not.toBeEmpty();

    const asked = await askTarget(page, "app");
    await asked.locator("button", { hasText: label("ui.collection_create") }).click();
    await expect(page.locator("#collectionName")).toBeFocused();
    await page.locator("#collectionName").fill("Kindergarten");
    await page.locator("#collectionName").blur();

    // The size the dialog starts on, which is the first of the four presets.
    await expect(row(page, "Kindergarten").locator(".collections__sub"))
      .toHaveText(label("ui.collection_row_app",
                        { rows: GRID.rows, columns: GRID.columns }));
  });

/* The row is drawn from the layout on screen, so it has to move when that
 * layout does.
 *
 * Both of these were wrong and wrong in the same way: paintCollections() ran
 * only when the *list* changed - opened, made, renamed, deleted - and an edit
 * inside the open Sammlung changes neither. So the count sat at the number it
 * had when the Sammlung was opened and the grid line named the size it used to
 * be, and either one came right on the next switch or reload, which is the
 * shape of a bug that looks like lost work.
 *
 * The tablet for both halves, because both of the row's two facts move here:
 * a talker's count is its sets, and its second line names no size at all.
 *
 * Nothing in this test switches Sammlung, reloads, or waits for a write - the
 * repaint is the editor's commit(), which draws before it saves. */
test("the open Sammlung's row follows what is done inside it", async ({ page }) => {
  await openCollection(page);

  const asked = await askTarget(page, "app");
  await asked.locator("button", { hasText: label("ui.collection_create") }).click();
  await expect(page.locator("#collectionName")).toBeFocused();
  await page.locator("#collectionName").fill("Kindergarten");
  await page.locator("#collectionName").blur();

  const mine = row(page, "Kindergarten");
  /* One, and it is a number rather than a blank: the row leaves the count empty
   * only when it is not known, and a Sammlung that has just been made is known
   * to hold exactly what it was made with - one page.
   *
   * **Pages on a tablet, not buttons.** The Editor port's count() still answers
   * in buttons, and the delete question still asks with that number; what
   * changed is the row, because the row now has the pages listed under it and a
   * "63" over a list of four is two units in one column. shell/collections.ts's
   * rowCount() carries the argument.
   *
   * What this line is for is unchanged: it is the number the next assertion has
   * to be a move away from. */
  await expect(mine.locator(".collections__count")).toHaveText("1");

  // A page, made the ordinary way - from under the list it is about - which is
  // the press that goes through commit().
  await page.locator(".pagelist__new").click();

  await expect(mine.locator(".collections__count")).toHaveText("2");

  /* And the second line, which is the half that was visibly self-contradictory:
   * the panel's own heading said the new size while the row an inch to its left
   * said the old one, both on screen at once. Growing, so that nothing is
   * thrown away and the press is the ordinary apply. */
  await openCollectionSettings(page);
  await openPanel(page, "#collectionEditorPanel");
  const card = page.locator("#collectionEditorPanel");
  await card.locator(".size")
    .filter({ has: page.locator("b", { hasText: /^4 . 7$/ }) }).click();
  await card.locator("button", { hasText: label("ui.app_grid_apply") }).click();
  await expect(page.locator("#collectionEditorState")).toHaveText(/^4 . 7$/);

  // The sheet is still open over it, and the row underneath has already moved.
  await expect(mine.locator(".collections__sub"))
    .toHaveText(label("ui.collection_row_app", { rows: 4, columns: 7 }));
});

test("a first visit has one collection, and it is open", async ({ page }) => {
  await openCollection(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toHaveClass(/active/);
  // Named for the day it was made, not left blank for the list to paper over.
  // The name span, not the row: the row also carries the count.
  await expect(rows(page).first().locator(".collections__name"))
    .toHaveText(namedForToday());
});

test("three can be made, switched between, and keep their own words", async ({ page }) => {
  await openCollection(page);

  // The first visit's Sammlung is unnamed, so the list draws one for it.
  const first = (await rows(page).first().locator(".collections__name").innerText()).trim();
  await put(page, 0, "The first one speaks");
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });

  await newCollection(page, "Nursery");
  // A new one is empty rather than a copy of the one that was open.
  await expectSaid(page, 0, "");
  await put(page, 0, "The second one speaks");
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });

  await newCollection(page, "Garden");
  await put(page, 0, "The third one speaks");
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });

  await expect(rows(page)).toHaveCount(3);

  // Back to the first, and it still says what was typed on it.
  await switchTo(page, first);
  await expectSaid(page, 0, "The first one speaks");

  await switchTo(page, "Nursery");
  await expectSaid(page, 0, "The second one speaks");
  await expect(page.locator("#collectionName")).toHaveValue("Nursery");

  // And all three survive the page being closed and opened again, which is
  // the whole of what "kept" means here.
  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await expectSaid(page, 0, "The second one speaks");
});

/* The order the sidebar shows: last written first. What makes it worth a test
 * is that it is the one thing about the list somebody could reasonably expect
 * to be creation order, and it is not. */
test("the one just edited is at the top of the list", async ({ page }) => {
  await openCollection(page);
  await newCollection(page, "Nursery");
  await newCollection(page, "Garden");
  await expect(rows(page).first()).toContainText("Garden");

  await switchTo(page, "Nursery");
  await put(page, 0, "Something typed here");
  await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });

  await page.reload();
  await expect(rows(page).first()).toContainText("Nursery");
});

/* And the other half of that rule: visiting a Sammlung is not working on it.
 *
 * Switching writes the Sammlung being left - so that what happens next reads a
 * store the screen agrees with - and every write is a touch of the stamp this
 * list is ordered by. So a switch with nothing typed behind it used to
 * reorder the list around the pointer: the one just left rose to the top,
 * which is where the finger already was, and the row that had just been
 * pressed slid down a place. Pressing the top row twice landed in two
 * different Sammlungen, which is what this last part is really about.
 */
test("visiting a collection does not move it, or the one left behind",
  async ({ page }) => {
    await openCollection(page);
    await newCollection(page, "Nursery");
    await newCollection(page, "Garden");
    await expect(rows(page).first()).toContainText("Garden");

    // Twice, and nothing typed in either: the second switch is the one that
    // used to show it, because it leaves a Sammlung that was not already top.
    await switchTo(page, "Nursery");
    await switchTo(page, "Garden");
    await expect(rows(page).first()).toContainText("Garden");
    await expect(rows(page).nth(1)).toContainText("Nursery");

    // As somebody meets it: the top row is still the row that was just
    // pressed, so pressing it again stays where it is rather than landing in
    // the one before it.
    await rows(page).first().click();
    await expect(rows(page).first()).toHaveClass(/active/);
    await expect(rows(page).first()).toContainText("Garden");
  });

/* An edit is a debounced save, so switching collection straight after typing is the
 * race that loses work: the pending write fires after the other collection is on
 * screen and lands the old text under the new collection's stamp. */
test("typing and switching at once does not spill one collection into the other",
  async ({ page }) => {
    await openCollection(page);
    // Both named, because switching is by name and the first visit's is not.
    await page.locator("#collectionName").fill("Kitchen");
    await page.locator("#collectionName").blur();
    await expect(row(page, "Kitchen")).toHaveCount(1);
    await newCollection(page, "Second");
    // Something to tell the second one by, so that arriving on it is
    // distinguishable from not having left the first yet.
    await put(page, 0, "Second collection");
    await expect(page.locator("#status")).toHaveText(SAVED, { timeout: 10_000 });

    await switchTo(page, "Kitchen");
    await expectSaid(page, 0, "");

    // And now the race this test is for: typed, and switched away from inside
    // the one-second debounce, with no wait for "saved" in between. The switch
    // writes what is on screen before it moves, or the pending write fires
    // afterwards and puts these words in the collection that is arriving.
    await put(page, 0, "Meant for the first collection");
    await switchTo(page, "Second");
    await expectSaid(page, 0, "Second collection");

    await switchTo(page, "Kitchen");
    await expectSaid(page, 0, "Meant for the first collection");
  });

/* The two halves of a destructive question, and the second one is the half
 * that gets left untested: a dialog somebody closes has to cost nothing. */
test("deleting asks first, and a dismissed question deletes nothing", async ({ page }) => {
  await openCollection(page);
  await newCollection(page, "Doomed");
  await expect(rows(page)).toHaveCount(2);

  const dialog = page.getByRole("dialog", { name: label("ui.collection_delete") });

  // Dismissed with the other button.
  await page.locator("#collectionMenu").click();
  await page.locator(".menu button", { hasText: label("ui.collection_delete") }).click();
  await expect(dialog).toBeVisible();
  // It names the collection and says how much goes with it - the row in the list
  // shows a name only, so "delete this" alone does not say what is inside.
  await expect(dialog.locator(".body")).toContainText("Doomed");
  await dialog.locator(".foot button").first().click();
  await expect(dialog).not.toBeVisible();
  await expect(rows(page)).toHaveCount(2);

  // Dismissed with Escape, which is the way out that answers nothing at all.
  await page.locator("#collectionMenu").click();
  await page.locator(".menu button", { hasText: label("ui.collection_delete") }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(rows(page)).toHaveCount(2);

  // And then answered.
  await page.locator("#collectionMenu").click();
  await page.locator(".menu button", { hasText: label("ui.collection_delete") }).click();
  await dialog.locator(".foot button").last().click();
  await expect(dialog).not.toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  // Never a page with no collection on it: what took its place is open.
  await expect(rows(page).first()).toHaveClass(/active/);
  await expect(page.locator("#device .cell")).toHaveCount(6);
});

/* The failure that has no failing assertion.
 *
 * The confirm used to resolve from the dialog's `close` event alone, reading
 * returnValue. That is the tidier shape and it hangs forever on a host that
 * closes the dialog without firing the event: the caller sits awaiting a
 * promise for the life of the page, and what the person sees is a button that
 * did nothing - no error, no dialog, nothing in the console. It was found by
 * hand, because a promise that stays pending fails no test.
 *
 * So the host is made into that one here. close() still hides the dialog, and
 * fires nothing. If the shared confirm is ever simplified back to reading
 * returnValue in a close listener, the collection below survives and this goes red.
 */
test("a host that closes the dialog without firing the event still answers",
  async ({ page }) => {
    await page.addInitScript(() => {
      const real = HTMLDialogElement.prototype.close;
      HTMLDialogElement.prototype.close = function (value?: string) {
        /* A real close, minus the one thing a promise must not depend on.
         *
         * This used to skip the real close and drop the `open` attribute
         * instead, which suppressed the event but also left the dialog in the
         * top layer - so the rest of the page stayed inert for ever after.
         * That was invisible while only one dialog was ever opened here and
         * nothing was pressed afterwards; it stopped being invisible when
         * making a Sammlung grew a question of its own, and every later step
         * failed for a reason that had nothing to do with what is under test.
         *
         * A capture listener on the dialog itself runs before any listener the
         * page registered on it, so stopping propagation there swallows the
         * event and nothing else. */
        if (value !== undefined) this.returnValue = value;
        this.addEventListener("close",
          (event) => event.stopImmediatePropagation(),
          { capture: true, once: true });
        real.call(this);
      };
    });

    await openCollection(page);
    await newCollection(page, "Doomed");
    await expect(rows(page)).toHaveCount(2);

    await page.locator("#collectionMenu").click();
    await page.locator(".menu button", { hasText: label("ui.collection_delete") }).click();
    const sheet = page.getByRole("dialog", { name: label("ui.collection_delete") });
    await sheet.waitFor();
    await sheet.locator(".foot button").last().click();

    // The answer arrived, so the collection went. Before the guard, this stayed 2.
    await expect(rows(page)).toHaveCount(1);
  });

test("deleting the last collection leaves a fresh one rather than nothing", async ({ page }) => {
  await openCollection(page);
  await expect(rows(page)).toHaveCount(1);

  await page.locator("#collectionMenu").click();
  await page.locator(".menu button", { hasText: label("ui.collection_delete") }).click();
  await page.getByRole("dialog", { name: label("ui.collection_delete") })
    .locator(".foot button").last().click();

  // The seed steps in, the same as a first visit. A page with no collection on it
  // is the one outcome that has nothing to offer.
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("#device .cell")).toHaveCount(6);
  await expectSaid(page, 0, "");
});

/* A rename lands on the Sammlung it was typed for, and not on the next one.
 *
 * The field is debounced, so between the last keystroke and the write there is
 * a window - and switching Sammlung inside it is not a strange thing to do, it
 * is what somebody does when they rename one and immediately go back to the one
 * they were working in. If the write reads "the open Sammlung" when it finally
 * runs rather than the one that was open when it was typed, the name lands on
 * whichever one is on screen by then: the Sammlung they switched *to* silently
 * takes the name they gave to the one they switched *from*.
 *
 * What keeps it right here is an ordering rather than a precaution: pressing a
 * row moves focus off the field first, the blur writes, and only then does the
 * switch happen - so by the time anything reads "the open Sammlung" the write
 * has already used the right one. That is worth a test precisely because it is
 * an ordering nobody wrote down. The obvious ways to break it are a switch that
 * does not go through a press, and a write that stops flushing on blur; both
 * would leave every other test in this file green.
 *
 * bildhaft does not rely on the ordering - it captures the id on the keystroke
 * instead - and @lautstark/design/rename leaves the choice to the caller on
 * purpose, because it owns the timing and not what is being renamed.
 *
 * A real-input test rather than a unit one, because the whole thing turns on
 * where focus is, and focus is exactly what a page poked from a console has
 * not got: driven that way the blur never fires, the debounce comes due after
 * the switch, and the name lands on the Sammlung that was switched to. That is
 * the failure this pins - it is just not reachable with a mouse.
 */
test("a rename lands on the collection it was typed for, not the next one", async ({ page }) => {
  await openCollection(page);
  // The seeded one has to be on screen before another is made: newCollection()
  // counts the rows first, and counting them before the first paint lands
  // makes every count after it one short.
  await expect(rows(page)).toHaveCount(1);
  await newCollection(page, "Kitchen");
  await newCollection(page, "Nursery");

  // Nursery is open. Type a new name for it and, without waiting for the write,
  // click Kitchen.
  await page.locator("#collectionName").fill("Bathroom");
  await row(page, "Kitchen").click();

  // Kitchen is what is open, and it is still called Kitchen.
  await expect(page.locator("#collectionName")).toHaveValue("Kitchen");
  await expect(row(page, "Kitchen")).toHaveCount(1);
  // The name went where it was typed.
  await expect(row(page, "Bathroom")).toHaveCount(1);
  await expect(row(page, "Nursery")).toHaveCount(0);

  // And it survives a reload, so this is the store and not just the drawing.
  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Bathroom")).toHaveCount(1);
  await expect(row(page, "Kitchen")).toHaveCount(1);
});

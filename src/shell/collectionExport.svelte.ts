/* Exporting the open Sammlung: one entry, the doors behind it, and the one
 * this Sammlung is for. The writers are in shell/packageExport.svelte.ts and behind
 * it; this decides only which of them are offered. */
import type { Component } from "svelte";
import { openParts } from "./parts.js";
import ExportTalkerOptions from "./ExportTalkerOptions.svelte";
import ExportChoiceBody from "./ExportChoiceBody.svelte";
import { openDeviceExport, openPackageExport } from "./packageExport.svelte.js";
import { state } from "../core/state.js";
import { saveNow } from "../core/save.js";
import { t } from "../core/texts.js";
import { reason } from "../core/errors.js";
import { targetOf } from "../core/targets.js";
import type { Target } from "../core/types.js";
import type { AppLayout, Layout } from "../core/types.js";
import { exportPagePackage, exportVocabulary } from "../backend/index.js";
import { MetaTalkRefused, pagePackageFileName, vocabularyFileName } from "../data/metatalk.js";
import { isGrid } from "../core/types.js";
import { download } from "@lautstark/werkzeuge/download";
import { status } from "./dom.js";
import { currentName, fileStem, haveCurrent } from "./openCollection.js";

/** One card of the export sheet: which of the exports it names, and its door.
 *
 * `which` is the middle of `ui.collection_export_for_*`, and `run` is the
 * function it presses. A door rather than a target, a kind or a flag: what is
 * carried here is already a decision about which writer to call, so there is
 * nothing left for a writer to branch on. That is the shape
 * exchange/SPEC.md §5.2 asks for, held one line further out than it asks.
 */
interface ExportDoor {
  which: string;
  run(): void;
}

/** What this Sammlung can honestly be written as, the one it is for first.
 *
 * **The Sammlung has known this all along.** Every one of them carries a
 * Target, the sidebar shows it under the name, and the export sheet used to
 * ask anyway - so somebody with a five-key Sammlung was asked, every time,
 * whether the file was for a tablet. `lead` is the answer that was already
 * there; `otherwise` is what is left, and it is left behind a fold.
 *
 * **The document export is not offered any more, and that is a decision
 * rather than a fault in it.** The card under ui.collection_export_for_other
 * wrote data/obf.ts's .obz - the keys and the names of the pictures, for other
 * AAC software to open - and it sat in the talker's fold from the day the
 * fold was made. It
 * was asked for and taken away: a card in a fold is still read past by
 * everybody who opens the fold for the one beside it, and this was the one
 * nobody was pressing. The writer stays where it is - backend/local.ts's
 * exportBoard(), which tools/obfcheck.html drives and
 * tests/unit/obf_roundtrip.test.ts holds - so what went is a door and not a
 * format. adr/0005's interoperability story is the argument for reopening it,
 * and reopening it is one ExportDoor here.
 *
 * If it is ever reopened it belongs in the talker's fold and nowhere else,
 * which was measured rather than reasoned: on an app layout obf.ts's
 * layoutToDocument() reads `layout.sets || []`, undefined and then empty, and
 * exportObz() answers 188 bytes of zip holding no boards at all - a file,
 * downloaded, named after the Sammlung, with none of it inside.
 *
 * **A tablet Sammlung has nothing to put in the fold, and that is a finding
 * rather than a simplification.** The talker's export was opened on an app
 * layout and watched: exportDevicePackage() refuses it outright - it checks
 * isDiy() and throws, because there are no sets and so nothing a device could
 * show. It is not demoted, because it is not an option: an entry that writes a
 * useless file is worse than no entry, which is exchange/SPEC.md §7.4's
 * argument about a control that looks live and does the wrong thing. So `lead`
 * stands alone and chooseExport() does not ask a question with one answer.
 *
 * **The other direction does work, and was checked the same way.** A talker
 * Sammlung exports as an app package: buildAppPackage() branches on
 * layout.target and diyBoards() is a written half of it, one board per set -
 * that is the path vorlaut-app's BuilderPackageTest opens. It is demoted, not
 * dropped, and it is the whole of the fold now.
 *
 * The writers are still three functions, and this decides only which of them
 * are offered. Nothing here is passed to one.
 */
function exportsFor(layout: Layout): { lead: ExportDoor; otherwise: ExportDoor[] } {
  const talker: ExportDoor = { which: "talker", run: () => { void exportDevice(); } };
  const app: ExportDoor = { which: "app", run: () => { void exportApp(); } };
  /* A Sammlung read from a MetaTalk vocabulary is for the talker iPad it came
   * from, so that is the door it leads with; the vorlaut app can still open it
   * and goes into the fold. Only such a Sammlung is offered this one: the
   * vocabulary is written from the file it was read from (data/metatalk.ts). */
  const metatalk: ExportDoor = { which: "metatalk", run: () => { void exportMetaTalk(); } };
  switch (targetOf(layout)) {
    case "metatalk": return { lead: metatalk, otherwise: [app] };
    case "app": return { lead: app, otherwise: [] };
    default: return { lead: talker, otherwise: [app] };
  }
}

/** The one entry, the doors behind it, and the one this Sammlung is for.
 *
 * **One button, two doors, three writers, and keeping those facts apart is the
 * whole of this.** What a person presses is one act - export this Sammlung -
 * which is what adr/0011 meant by "one action ... whatever kind of board it
 * is", and it says in the same breath that the writers stay three. They share
 * no code path because exchange/SPEC.md §5.2 makes that a licensing guarantee
 * rather than a tidiness preference: the talker's export never writes a
 * METACOM symbol as pixels, and a refusal enforced by an argument is one call
 * site away from being untrue.
 *
 * So the choice is spent here and never travels. Each card names one of the
 * functions below literally, and each of those names one door; nothing
 * carries a kind, a flag or a target past this line for a writer to branch on.
 * A dispatch that decided *inside* an export which package to write is the
 * thing §5.2 forbids by name, and there is no such value to pass.
 *
 * **It leads with an answer rather than opening with a question**, and that is
 * the change. This was three equal cards under a heading asking what the file
 * was for - a question the Sammlung had already answered. exportsFor()
 * above reads that answer. The Sammlung's own export is the one card standing
 * on its own above the fold; whatever else it can honestly be written as is
 * inside a panel that has to be opened. The title says the act now, out of the
 * same key the menu entry uses, because a sheet that is not asking anything
 * should not be headed with a question mark.
 *
 * A card fires rather than selects, which is where this differs from
 * askTarget(): that dialog has a second question inside it and this one has
 * none. Nothing is written on the press either - both exports cost minutes,
 * and each opens the sheet that names the Sammlung and asks again before
 * anything is synthesised.
 *
 * **Dismissed, it does nothing at all** - not even the save each export
 * begins with, because the save is inside them rather than in front of them. A
 * cancelled dialog costs nothing, and the answer to one that costs something
 * is never to take the dialog away.
 */
/** What the sheet is holding: the door this Sammlung is for, whatever else it
 *  can be written as, and what a press on one does. */
export interface ExportChoice {
  /** The device this Sammlung is for, as `ui.collection_export_for_*` names it. */
  lead: ExportDoor;
  /** What else it can honestly be written as, each with what it loses. */
  otherwise: ExportDoor[];
  /** What that device asks before its file is written, or null. */
  options: Component<Record<string, never>> | null;
  /** MetaTalk alone: the whole vocabulary, or some of its Seiten as a
   *  Seitenpaket - and which. */
  scope: "all" | "pages";
  pages: string[];
  readonly allPages: { id: string; name: string }[];
  /** Whether "An Tablet senden" stands beside Speichern. */
  readonly sends: boolean;
  /** Speichern, and An Tablet senden. */
  save(): void;
  send(): void;
  take(door: ExportDoor): void;
}

/** The vorlaut-App's options, which are the tablet editor's to draw - the
 * shell may not import that directory. Handed over the way
 * collectionSheetPanel() hands the grid panel, and taken back the same way. */
let appOptions: Component<Record<string, never>> | null = null;

export function collectionExportOptions(draw: Component<Record<string, never>> | null): void {
  appOptions = draw;
}

/** Per Ziel, what its export asks. MetaTalk asks nothing: the iPad sets its
 *  own voice and its own timings. */
function optionsFor(target: Target): Component<Record<string, never>> | null {
  switch (target) {
    case "diy": return ExportTalkerOptions;
    case "app": return appOptions;
    default: return null;
  }
}

export function chooseExport(asked: { pages?: string[] } = {}): void {
  if (!haveCurrent()) return;

  const layout = state.layout;
  const target = targetOf(layout);
  const offered = exportsFor(layout);
  /* One sheet for every Ziel (adr/0028, and the mockup agreed for it): the
   * device the Sammlung is for, what that device asks, Speichern - and for the
   * vorlaut-App An Tablet senden beside it - then "In ein anderes Format".
   * Nothing is written before a press on one of those. */
  const choice: ExportChoice = $state({
    lead: offered.lead,
    otherwise: offered.otherwise,
    options: optionsFor(target),
    scope: asked.pages?.length ? "pages" : "all",
    pages: asked.pages ?? [],
    get allPages() {
      return isGrid(layout) ? layout.pages.map((one, at) => ({ id: one.id, name: one.name.trim() || t("ui.app_page_n", { n: at + 1 }) })) : [];
    },
    sends: target === "app",
    save() {
      sheet.close();
      if (target === "metatalk") {
        if (choice.scope === "pages") void exportPages($state.snapshot(choice.pages));
        else void exportMetaTalk();
      } else if (target === "app") void exportApp("save");
      else void exportDevice(true);
    },
    send() { sheet.close(); void exportApp("send"); },
    take(door) { sheet.close(); door.run(); },
  });

  const sheet = openParts<ExportChoice>({
    title: t("ui.collection_export_button"),
    state: choice,
    class: "sheet--choices",
    body: ExportChoiceBody,
  });
}

/** The Sammlung as the talker's own .obz: the sources, the negation flags and
 * the 16 kHz WAVs a talker plays.
 *
 * The third door, all the way down, for the reason the other two are two -
 * exchange/SPEC.md §5.2 and adr/0010. It is the card a talker Sammlung's
 * export sheet leads with now rather than one entry of three, and that changed
 * nothing here: what a person presses and what gets written are different
 * questions, and only the first of them was ever three-by-accident.
 *
 * **It is also, since adr/0011, the only way a Sammlung reaches a device.**
 * The button that sent one is gone and so is the build behind it; this file is
 * what a talker is given, and loader/ is the page that gives it. Two things
 * follow. It gets the same progress-and-stop sheet the app package has, since
 * it synthesises rather than copying a build that was already paid for. And
 * the sheet says where the file goes next, because the page that finishes the
 * job is an address nobody would guess - shell/packageExport.svelte.ts's
 * openDeviceExport() is where both live.
 */
async function exportDevice(start = false): Promise<void> {
  if (!haveCurrent()) return;
  await saveNow();
  openDeviceExport(currentName(), fileStem(), start);
}

/** The Sammlung as the package the Android viewer opens: pictures and
 * recordings baked in as files.
 *
 * A second function rather than an option on the first, all the way down to
 * the backend - exchange/SPEC.md §5.2, and the note above exportAppPackage().
 * The menu entry it used to have of its own goes through chooseExport() now;
 * the door is untouched, which is the only half that rule is about.
 *
 * Both kinds of Sammlung reach it and they reach it differently, which is
 * exportsFor()'s doing. A tablet Sammlung is led straight here, because this
 * is the only thing it can honestly be written as. A talker Sammlung finds it
 * folded away under its own export, because it works there too - buildAppPackage()
 * has a diyBoards() half - but it is not what that Sammlung is for.
 *
 * The wait, the count and the way to stop are in shell/packageExport.svelte.ts, and
 * they are there because a full tablet Sammlung is hundreds of syntheses.
 */
async function exportApp(intent?: "save" | "send"): Promise<void> {
  if (!haveCurrent()) return;
  await saveNow();
  openPackageExport(currentName(), fileStem(), intent);
}

/** The Sammlung as the MetaTalk vocabulary it was read from, for the talker
 * iPad: a file somebody sends there and imports as a vocabulary.
 *
 * No progress sheet, unlike the two above: nothing is synthesised and no
 * picture is baked - MetaTalk speaks with its own voice and draws METACOM by
 * name - so the file is ready as soon as it is zipped. */
async function exportMetaTalk(): Promise<void> {
  if (!haveCurrent()) return;
  await saveNow();
  const name = currentName();
  try {
    const { blob, missing } = await exportVocabulary(name);
    download(blob, vocabularyFileName(fileStem(), state.layout as AppLayout));
    status(missing
      ? t("ui.metatalk_exported_missing", { name, n: missing })
      : t("ui.metatalk_exported", { name }));
  } catch (error) {
    status(error instanceof MetaTalkRefused && error.code === "grid"
      ? t("ui.metatalk_grid")
      : t("ui.collection_export_failed", { error: reason(error) }));
  }
}

/** Some Seiten as MetaTalk's Seitenpaket, for the iPad to add to the
 *  vocabulary it has (data/metatalk.ts, writePagePackage()). */
async function exportPages(pageIds: string[]): Promise<void> {
  if (!haveCurrent() || !isGrid(state.layout)) return;
  await saveNow();
  const layout = state.layout as AppLayout;
  const chosen = layout.pages.filter((one) => pageIds.includes(one.id)).map((one) => one.name);
  try {
    const { blob, missing } = await exportPagePackage(pageIds);
    download(blob, pagePackageFileName(fileStem(), layout, chosen));
    const name = chosen.join(", ");
    status(missing
      ? t("ui.metatalk_pages_exported_missing", { name, n: missing })
      : t("ui.metatalk_pages_exported", { name }));
  } catch (error) {
    status(error instanceof MetaTalkRefused && error.code === "grid"
      ? t("ui.metatalk_grid")
      : t("ui.collection_export_failed", { error: reason(error) }));
  }
}

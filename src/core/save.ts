// Writing the layout back, and everything that can go wrong doing it.
//
// saveTimer, unsaved and layoutVersion live here and nowhere else. They were
// three of the eleven at the top of the old script; nothing outside this file
// ever read them, and nothing can now.
import { status, statusRests } from "../shell/dom.js";
import { conflict } from "../shell/conflict.svelte.js";
import { reason } from "./errors.js";
import { loadLayout, saveLayout } from "../backend/index.js";
import { state } from "./state.js";
import { t } from "./texts.js";
import { paintCollectionLanguage } from "../shell/voices.svelte.js";
import { editorFor, FIRST_TARGET, showEditorFor } from "./editor.js";
import type { Layout } from "./types.js";

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let layoutVersion: string | null = null;   // the state this page loaded
// What the page holds and the store does not. Set by every caller that has
// something to write (see save()), put down again by the write that lands it,
// and read by two: the prompt on the way out of the window, and saveNow(),
// which declines to write when there is nothing behind the call.
let unsaved = false;
// A write that has been under way for longer than any write should take. Set
// by doSave()'s timer, put down when the write settles, and read by
// saveSoon() so that typing on does not paper over it with "not saved yet".
let slow = false;
// Ten seconds: a write to a folder on this machine takes milliseconds, and
// one on a share across the house well under a second.
const SLOW_SAVE = 10_000;

/* The arriving layout's language, shown - and deliberately not put in force.
 *
 * This function used to call setLanguage(): a Sammlung carried one language
 * field, and opening one re-languaged the editor around whoever opened it.
 * That was the reading half of a single control that wrote both - somebody
 * building an English talker had to work in an English page, and switching
 * Sammlung moved their page under them. The layout's language is the device's
 * own menu language now, and this page's is remembered in this browser (see
 * CHOICE in boot.ts), which is why nothing here touches LANG, applyTexts() or
 * the button naming the page's language.
 *
 * What is left is the one thing that does go stale when a layout arrives: the
 * control that names *this Sammlung's* language, over in the settings sheet.
 * At every arrival rather than only at load, because the sheet can be open
 * while a layout is replaced - importing a board is a button inside it.
 *
 * The sheet's markup is mounted once with the page, so there is always
 * something there to paint, whether or not anybody has opened it. */
function sayCollectionLanguage() {
  paintCollectionLanguage();
}

export async function load() {
  // The seed is an editor's, and it is only ever used on a browser that has
  // never had a Sammlung in it. Asking for it unconditionally is cheaper than
  // the round trip that would tell us whether it is needed.
  //
  // From the registry rather than from the editor on screen, and that is not
  // interchangeable: on the very first load there is no editor on screen,
  // because which one to show is read off the layout this line is fetching.
  // FIRST_TARGET is what a browser with nothing in it gets.
  const fresh = await loadLayout(editorFor(FIRST_TARGET).blank());
  layoutVersion = fresh.version;
  state.layout = fresh.layout;
  // The order here no longer carries an argument. It did while this line put a
  // language in force: everything below draws labels, so a switch after them
  // left the page half in the language the browser had guessed. Nothing is
  // switched now - this paints one control in a sheet nothing else here
  // touches - and it stays first only because that is where it has always been.
  sayCollectionLanguage();
  conflict.shown = false;
  conflict.fromFolder = false;
  unsaved = false;
  status("");
  // Which editor this Sammlung needs, put on screen, and then told to let go
  // of wherever it was standing. Both halves of that are core/editor.ts's:
  // this file may not name an editor, and until there were two of them the
  // second half was the whole of it.
  showEditorFor(state.layout);
}

// One second after the last keystroke. Shorter gains nothing - it does not
// feel faster but produces markedly more writes.
export function saveSoon() {
  clearTimeout(saveTimer);
  unsaved = true;
  status(t(slow ? "ui.save_slow" : "ui.unsaved"));
  saveTimer = setTimeout(save, 1000);
}

/* Save what is on screen now, if there is anything to save.
 *
 * The debounce is dropped first and unconditionally - otherwise it fires
 * afterwards and writes the same thing a second time, and worse, it fires
 * after the page has moved on and writes this layout into whatever Sammlung is
 * open by then.
 *
 * Then the question. Every caller here saves *before doing something else* -
 * switching Sammlung, making one, exporting one, building one - so that what
 * happens next reads a store the screen agrees with. None of them is an edit,
 * and until now all of them wrote anyway.
 *
 * That was not free. Every write is a touch of `updatedAt` (data/store.ts) and
 * the sidebar is ordered by it, so a write with no change behind it said
 * "somebody has just worked on this one" about a Sammlung nobody had touched -
 * and the list acted on it. Leaving a Sammlung floated it to the top, which
 * moved every row below it while somebody was looking at them; pressing the
 * top row twice landed in two different Sammlungen, because the first press
 * put the one just left where the finger already was. conventions.md §1.4 is
 * about the Sammlung *being worked on* rising, and visiting one is not working
 * on it.
 *
 * `unsaved` is what makes the question answerable: it means the page holds
 * something the store does not. save() below sets it, so every path that has
 * something to write goes on writing it - what is skipped here is only the
 * save that had nothing to say.
 *
 * The chain rather than a resolved promise, so this still keeps the guarantee
 * the callers actually wait on: a write already in flight - an editor's
 * commit() does not await its own - has landed by the time this settles.
 */
export function saveNow() {
  clearTimeout(saveTimer);
  if (!unsaved) return saveChain;
  return save();
}

/** Put a whole different layout in place of what is on screen, and write it.
 *
 * The board import is the caller. It saves rather than leaving the new board
 * unsaved: opening a file is somebody's decision already, and a page sitting
 * on an imported board that is not written anywhere is a state nobody can tell
 * apart from a saved one by looking.
 */
export async function replaceLayout(layout) {
  state.layout = layout;
  sayCollectionLanguage();
  // An imported Sammlung may be for the other target than the one on screen,
  // so this is the same call load() makes rather than a bare showEditor().
  showEditorFor(state.layout);
  // Said rather than assumed: what is on screen is a layout the store has never
  // seen, and saveNow() declines to write when nothing has said so.
  unsaved = true;
  await saveNow();
}

/* The layout as one string, so that what came back can be held against what
 * went out.
 *
 * Structural, and that is a fix rather than a simplification. It used to walk
 * `sets`, trimming and upper-casing each field, because app.py normalised a
 * layout on the way into the file and the two ends had to be brought into one
 * shape before they could be compared. There is no app.py - writeLayout()
 * keeps the bytes it is handed - so the normalising was comparing against a
 * rule nothing applies any more.
 *
 * Once a layout could be a tablet's it was doing worse than nothing. Every app
 * Sammlung reduces to `{"sets":[]}`, so the one check standing between a wrong
 * write and silence agreed with itself about all of them: the pages could have
 * come back empty and this would have said the file holds what the screen
 * holds.
 *
 * Key order is settled rather than trusted. JSON.stringify walks an object in
 * insertion order, and the value coming back has been through a parse that
 * need not rebuild it in the order the page built it - so two objects meaning
 * the same thing can stringify differently, which would report a mismatch that
 * is not one.
 */
function comparable(layout: Layout): string {
  return JSON.stringify(canonical(layout));
}

/** The same value with every object's keys in sorted order, all the way down.
 *  Arrays keep their order, because in a layout an array is a sequence
 *  somebody arranged - the pages in the strip, the keys on a set. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    out[key] = canonical((value as Record<string, unknown>)[key]);
  }
  return out;
}

// Process saves one after another. Two at once would reject each other via
// the state check - and the caller could no longer wait for the write to have
// actually happened.
let saveChain = Promise.resolve();

export function save() {
  /* A call here is the statement that there is something to write, and it is
   * the only one some callers can make. Typing says so through saveSoon() and
   * its flag; an editor's commit() has no other way to say it, and neither has
   * the conflict banner's "keep my version", which is this page deliberately
   * re-asserting a version the store disagrees with.
   *
   * So the flag is set here rather than at each of them. What it means is
   * exactly what saveNow() reads it as - the page holds something the store
   * does not - and doSave() below puts it down again once that has stopped
   * being true. */
  unsaved = true;
  saveChain = saveChain.then(doSave, doSave);
  return saveChain;
}

/* A write that does not come back is said, not waited out in silence.
 *
 * On 2026-12-02 one did not come back for minutes: the folder write under it
 * had opened its swap file and the page stopped running before it closed it
 * (data/folder.ts). Every save after it queues on saveChain, so the line said
 * ui.unsaved - true, and indistinguishable from the second after a keystroke. Now it says that the write is stuck, until the write settles. */
async function doSave() {
  clearTimeout(saveTimer);
  const stuck = setTimeout(() => { slow = true; status(t("ui.save_slow")); }, SLOW_SAVE);
  try {
    await saveOnce();
  } finally {
    clearTimeout(stuck);
    slow = false;
  }
}

async function saveOnce() {
  try {
    // What goes out is a copy taken now, and what comes back is held against
    // that copy. The write awaits twice before it is done - for a pull still
    // reading, before it serialises, and for the folder mirror after - and
    // typing goes on meanwhile into state.layout. Handed the live object, the
    // store wrote whatever it held at serialise time, and the check below then
    // compared the file with a layout edited since: on 2026-12-03, with a
    // 4.65 MB Sammlung whose mirror took long enough to type into, every such
    // save raised ui.conflict_mismatch over a file that held exactly what had
    // been sent.
    const sent = JSON.parse(JSON.stringify(state.layout)) as Layout;
    const wanted = comparable(sent);
    const result = await saveLayout(sent, layoutVersion);
    if (result.conflict) {
      // Nothing was written. Which of the two states counts is not this
      // page's decision to make. layoutVersion stays where it was, so that a
      // keystroke after this conflicts again rather than going out over
      // whoever wrote first - the folder's writer too, whose file the next
      // mirror would otherwise replace without asking.
      conflict.text = t("ui.conflict_elsewhere");
      if (result.from === "folder") conflict.fromFolder = true;
      conflict.shown = true;
      status(t("ui.not_saved"));
      return;
    }
    layoutVersion = result.version ?? null;
    // Do NOT replace state.layout with the answer here. The input fields hang
    // off exactly these objects; a fresh graph from the server would leave
    // their handlers pointing at nothing, and everything typed afterwards
    // would be lost until the next render() rebuilds the fields.
    const saved = result.saved;

    // Verify instead of trust: does the file really hold what was sent?
    // If not, better to say so loudly than to lose it quietly. A write that
    // came back without a layout at all takes the same branch, and for the
    // same reason: it has certainly not saved what was sent.
    if (!saved || comparable(saved) !== wanted) {
      conflict.text = t("ui.conflict_mismatch");
      conflict.shown = true;
      status(t("ui.saved_wrong"));
      return;
    }

    conflict.shown = false;
    conflict.fromFolder = false;
    // An edit made while the write was out is not in the file yet. Its own
    // save is already queued - saveSoon()'s timer or a commit()'s save() - so
    // the flag and the line stay as they were until that one lands.
    if (comparable(state.layout) !== wanted) {
      status(t("ui.unsaved"));
      return;
    }
    unsaved = false;
    statusRests(t("ui.saved"));
  } catch (error) {
    status(t("ui.save_failed", { error: reason(error) }));
  }
}

/** The banner's first answer: deliberately force through what this page holds.
 *
 * Here rather than on the component that draws the button, because it is about
 * layoutVersion, which does not leave this file. The other answer is load()
 * above and needs no wrapper. shell/Conflict.svelte binds both. */
export async function keepMine(): Promise<void> {
  const fresh = await loadLayout(editorFor(FIRST_TARGET).blank());
  layoutVersion = fresh.version;
  await save();
}

/** The banner's second answer where the folder was the other writer: the
 * folder's copy, which load() cannot give - load() reads this browser's, and
 * that holds the edit the folder refused.
 *
 * `pull` is the folder read (data/store.ts's pullFromFolder, handed in by the
 * banner because this file does not reach into data/). The edit on screen is
 * let go of first: it is what the person just chose to drop, and leaving
 * `unsaved` up would have the reload ask them a second time. */
export async function takeFolders(pull: () => Promise<boolean>): Promise<void> {
  clearTimeout(saveTimer);
  unsaved = false;
  if (await pull()) location.reload();
  else await load();
}

/** Whoever closes the window while something is outstanding should notice.
 *
 * The whole of what is left of wireConflict(), which also bound the banner's
 * two buttons by id. They are handlers on shell/Conflict.svelte now; this one
 * is a listener on the window and belongs to nothing that is drawn. */
export function wireConflict() {
  window.addEventListener("beforeunload", (event) => {
    if (!unsaved) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

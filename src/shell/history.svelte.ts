/* The browser's Back and Forward, and the address they move through.
 *
 * adr/0029 has the decision. What is here is the half that touches `history`:
 * an entry for every change of page or Sammlung, the entries that make Back
 * close a sheet, and the one queue that keeps a quick second press from
 * overtaking a Sammlung that is still loading.
 *
 * What a page *is* is not known here. The editor on screen says which one it
 * is standing on and what it is called (core/editor.ts's `place`), and what
 * going to an entry means is shell/collections.ts's, handed in through
 * useRestore() - that module imports this one.
 *
 * ## Back closes a sheet, by way of an entry of its own
 *
 * Back cannot be refused, only answered: by the time a page hears of it the
 * browser has already moved, and from the first entry it has left the site. So
 * every open dialog has an entry above the page's, with the same address, and
 * pressing Back takes that one off. `sheets` in history.state is how many
 * dialogs were open at an entry.
 *
 * Closing one by hand leaves its entry where it is, *spent*, and nothing is
 * asked of the browser. The next page or the next sheet takes it over, so it
 * is never anywhere but last, and Back steps over it. Stepping back at once
 * was tidier and was wrong: history.go() answers later, and one still on its
 * way cancels a reload - the reload a restore or "delete everything" ends in
 * included, which would leave the old boards standing on screen.
 *
 * Every dialog in the product is a native <dialog>, whichever package drew it,
 * and close() is what its ✕ calls. So one observer on the `open` attribute
 * covers all of them and nothing that opens one has to know about this.
 *
 * ## Where a step is asked for, it is waited for
 *
 * Two spent entries under a new page are one too many, and only a step takes
 * one off. A pushState() made before it is answered would land on whichever
 * entry the browser has got to, so `stepping` is up until popstate says so and
 * new entries queue in `owed`.
 */
import { editor, haveEditor } from "../core/editor.js";
import { held } from "./openCollection.js";
import { layout, t } from "./live.svelte.js";
import { nameOff, nameShown } from "./nameField.svelte.js";
import { readPlace, writePlace, type Place } from "./place.js";

/** Nothing is written or followed until the page has booted: before that there
 *  is no place to name, and a rescue sheet must stay out of the history. */
let ready = false;

/* --- Where the page is ----------------------------------------------------- */

function shown(): string | null {
  const collection = held.list.current;
  if (!collection || !haveEditor()) return null;
  return writePlace({ collection, page: editor().place?.here() });
}

/** The address, in the spelling this page writes it in. */
function addressed(): string | null {
  const at = readPlace(location.hash);
  return at && writePlace(at);
}

const sheetsHere = (): number =>
  (history.state as { sheets?: number } | null)?.sheets ?? 0;

/* --- One thing at a time --------------------------------------------------- */

let turn: Promise<unknown> = Promise.resolve();

/** After everything already asked for has finished. For what must not
 *  interleave with a change of Sammlung. Never call it from inside a turn and
 *  wait for the answer: that turn is the one it is waiting for. */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = turn.then(work);
  turn = run.catch(() => undefined);
  return run;
}

/** How many changes of Sammlung are asked for and not finished. A rune because
 *  the title holds still meanwhile - see pageTitle(). */
let travelling = $state(0);
/** How many of those are Back or Forward. */
let backs = 0;

/** Put a different Sammlung on screen, and give it an entry.
 *
 * Every way of doing that goes through here - a row, a new one, an import, a
 * delete - because the layout arrives before the list knows which one is open,
 * and an address read in between would name one Sammlung's page in another. */
export function travel<T>(work: () => Promise<T>): Promise<T> {
  travelling += 1;
  return inTurn(async () => {
    try {
      return await work();
    } finally {
      travelling -= 1;
      // Not where Back was pressed while this was loading: the browser is on
      // that entry already, and one added now would undo the press.
      if (!backs) enter();
    }
  });
}

/** The editor is standing on a different page. */
export function moved(): void {
  // In the middle of a change of Sammlung the end of it says so, once.
  if (!travelling) enter();
}

/* --- Entries --------------------------------------------------------------- */

/** Entries to add, in order, once the browser is where it should be. */
const owed: string[] = [];
/** A step back this page asked for and has not heard about. */
let stepping: ReturnType<typeof setTimeout> | null = null;

function enter(): void {
  const at = shown();
  if (!ready || !at || at === (owed.at(-1) ?? addressed())) return;
  owed.push(at);
  settle();
}

function step(by: number): void {
  /* A step nobody answers would hold every later entry back. It should not
     happen - there is an entry under each one a sheet added - but a browser
     that restored half a history can make it, and then the honest thing is to
     call this entry what the screen says it is. */
  stepping = setTimeout(() => {
    stepping = null;
    history.replaceState({ sheets: open().length }, "");
    settle();
  }, 1000);
  history.go(-by);
}

/** The entry the browser was at when last looked: what a press of Back left. */
let left = { sheets: 0, at: null as string | null };
const look = (): void => { left = { sheets: sheetsHere(), at: addressed() }; };

/** Bring the history into line with the screen. */
function settle(): void {
  if (!ready) return;
  while (!stepping) {
    const there = sheetsHere();
    if (owed.length) {
      // A sheet's entry has done its work once the page under it has moved,
      // so the new page takes its place.
      if (there > 1) step(there - 1);
      else if (there) history.replaceState({ sheets: 0 }, "", owed.shift());
      else history.pushState({ sheets: 0 }, "", owed.shift());
    } else if (there < open().length) {
      history.pushState({ sheets: there + 1 }, "");
    } else break;
  }
  look();
}

/* --- Sheets ---------------------------------------------------------------- */

/** The open dialogs in the order they were opened, which is the order they are
 *  stacked in. */
let stack: HTMLDialogElement[] = [];

function open(): HTMLDialogElement[] {
  stack = stack.filter((one) => one.open && one.isConnected);
  return stack;
}

function watchSheets(): void {
  const before = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
  stack.push(...before);
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (!(target instanceof HTMLDialogElement)) continue;
      stack = stack.filter((one) => one !== target);
      if (target.open) stack.push(target);
    }
    // At once, so that the entry is there before anybody can press Back at it.
    settle();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
}

/* --- Back and Forward ------------------------------------------------------ */

type Restore = (to: Place | null) => Promise<void>;
let restore: Restore = () => Promise.resolve();

/** Called once, by the module that knows how to open a Sammlung. */
export function useRestore(fn: Restore): void {
  restore = fn;
}

/** Up while Back is stepping over a spent entry. */
let skipping: ReturnType<typeof setTimeout> | undefined;

function popped(): void {
  const ours = stepping !== null;
  const skipped = skipping !== undefined;
  if (stepping) clearTimeout(stepping);
  clearTimeout(skipping);
  stepping = null;
  skipping = undefined;

  if (!ours) {
    const there = sheetsHere();
    const up = open();
    // Off an entry a sheet had added, and onto one for the same page.
    const down = !skipped && there < left.sheets && addressed() === left.at;
    if (down && !up.length) {
      /* The sheet was closed by hand, so the press was meant for the page. Where
         there is nothing before it no answer comes, hence the timer. */
      skipping = setTimeout(() => { skipping = undefined; }, 500);
      look();
      history.go(-(there + 1));
      return;
    }
    // The newest first, and one at least: that is what was pressed for.
    const over = Math.max(up.length - there, down ? 1 : 0);
    for (const one of up.slice(up.length - over).reverse()) one.close();
  }
  settle();
  if (owed.length || stepping) return;
  /* A step of this page's own changes nothing on screen, so where the two
     disagree it is the address that is behind. And while a Sammlung is loading
     the end of that says where it landed. */
  if (ours) { if (!travelling) correct(); }
  else if (travelling || addressed() !== shown()) follow();
}

/** Go where the address says, and correct it if there is nothing there. */
function follow(): void {
  /* A name still waiting out its debounce belongs to what is on screen now.
     Leaving a field is what writes it, and Back - unlike a press on a row -
     leaves none. */
  const field = document.activeElement;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.blur();

  travelling += 1;
  backs += 1;
  void inTurn(async () => {
    try {
      // Again where Back was pressed once more meanwhile.
      let to: string;
      do {
        to = location.hash;
        await restore(readPlace(to));
      } while (location.hash !== to);
    } finally {
      travelling -= 1;
      backs -= 1;
      correct();
    }
  });
}

/** Replaced, never pushed: an entry that names something deleted would
 *  otherwise put a new one in front of itself on every Back. */
function correct(): void {
  const at = shown();
  if (at && at !== addressed()) history.replaceState(history.state, "", at);
  look();
}

/** The page has booted and is standing where it means to. */
export function beginHistory(): void {
  if (ready) return;
  ready = true;
  window.addEventListener("popstate", popped);
  watchSheets();
  correct();
  // For a sheet that is open already.
  settle();
}

/* --- The title ------------------------------------------------------------- */

const APP = "vorlaut";

/** What the tab says, and what the browser lists an entry as. Null while a
 *  Sammlung is on its way: the browser puts a title on the entry it is at, and
 *  until the new one exists that is the page being left. */
export function pageTitle(): string | null {
  if (travelling) return null;
  layout();
  if (nameOff() || !haveEditor()) return APP;
  const name = editor().place?.name()
    ?? (nameShown().trim() || t("ui.collection_unnamed"));
  return `${name} – ${APP}`;
}

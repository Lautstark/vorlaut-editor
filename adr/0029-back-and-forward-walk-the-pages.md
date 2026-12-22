# ADR 0029 — Back and Forward walk the pages, and the address names one by id

**Status:** built · **Date:** 2026-12-22 · **Applies to:**
[`src/shell/place.ts`](../src/shell/place.ts),
[`src/shell/history.svelte.ts`](../src/shell/history.svelte.ts),
[`src/shell/collections.ts`](../src/shell/collections.ts),
[`src/core/editor.ts`](../src/core/editor.ts)

## Context

The editor did not touch the browser's history. A Sammlung holds many pages
and moving between them is most of the work, so Back is what a hand does after
following a key — and it left the editor. A reload landed on the start page of
whatever had been open last.

## Decision

**The address is `#/<sammlung-id>/<page-id>`**, and `#/<sammlung-id>` for a
DIY-Talker, whose pages it does not name.

- A hash, because the site is static files on GitHub Pages, which answers a
  real path with 404 on a reload — and because what follows `#` is never sent
  to a server.
- Ids, because a rename must not break an entry.
- Flat, because pages are a graph. Several pages can lead to one, so a nested
  path would name one way there as though it were the way.

**Every change of page or Sammlung is one entry**, whatever caused it. Back
only navigates; it undoes nothing.

**What is gone is corrected, not added.** A page that no longer exists is the
Sammlung's start page; a Sammlung that no longer exists is the one that is
open. The entry is replaced, or Back would meet it again on every press.

**An open dialog has an entry of its own**, with the same address as the page
under it. Back cannot be refused, only answered after the browser has moved —
and from the first entry it has already left the site. So the entry has to be
there before the press. A sheet closed by hand leaves its entry spent: the next page
or sheet takes it over, and Back steps over it. Stepping off it at once was
built first, and the step cancelled a reload that came right behind it. One
observer on the `open` attribute finds every `<dialog>`, whichever package drew
it; nothing that opens one knows about this, and no package had to change.

**The shell does not learn what a page is.** `Editor.place` is an id, a name
and a way to go there. The talker's editor has none.

**Changes of Sammlung take turns.** Opening, making, importing, deleting and
going Back to one all load a layout and then repaint the list, and in between
the two disagree about which Sammlung is open. They run one after another in
`travel()`, and the last press wins.

## What it costs

- After Back has passed a closed sheet, the browser's Forward button has one
  press in it that does nothing. Opening a sheet also drops whatever Forward
  held, as any new entry does.
- An entry whose page was deleted is a press of Back that shows the start page,
  even where the start page is already on screen.
- An address naming another Sammlung than the one open last — a bookmark, a
  second tab — waits for the folder before the first paint, because changing
  which one is open is a write and writes wait
  ([ADR 0027](0027-the-copy-first-the-folder-after.md)). An ordinary reload
  does not.

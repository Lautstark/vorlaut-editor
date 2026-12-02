# ADR 0027 — The browser's copy first, the folder after

**Status:** built · **Date:** 2026-12-02 · **Applies to:**
[`src/main.ts`](../src/main.ts), [`src/data/store.ts`](../src/data/store.ts)

The same decision bildhaft made a week earlier, in its adr/0005, for the same
reason. Where the two differ, this says why.

## Context

Opening the editor took long enough to ask about. Without a folder it did not:
the built page, served locally, has the sidebar and the board standing in
30–45 ms. With one, `main.ts` did this before anything was drawn:

1. `ablage.restore()` — the remembered handle and a permission query. Cheap.
2. **`pullFromFolder()`** — the mark, then every Sammlung's file and every
   layout's file, opened, read and parsed one after another; then both stores
   cleared and written again, and a standing backup scheduled for it.

Only then `start()`. Step 2 is the whole wait, and it is a count of file-system
calls times what each costs. A folder somebody picked is brokered by the
browser rather than answered by it, and one inside a sync client is slower
again, so the same library was put in a real directory handle and every handle
call given a price. Thirty Sammlungen, three reloads each, the built page:

| | anything on screen |
|---|---|
| no folder | 30–45 ms |
| folder, 2 ms a call | 230–250 ms |
| folder, 10 ms a call | 855–930 ms |

About 130 calls a start, so it grows with the library and with the price, and
nothing in it is the editor's own work.

Measuring it turned up a second thing, which was worse: with a folder
connected the page **reloaded itself every thirty seconds**. The watch
compares each poll with the one before, nothing but a poll ever counted as
having looked, and `main.ts` arms the watch right after a read — so the first
poll found every file "appeared", pulled, and reloaded, forever. That one was a
dependency's half: sicherung 1.21 makes a read count as a look, and it landed
on its own as `fix(deps): sicherung 1.21` before this.

### The sentence this replaces

`main.ts` said, above the read:

> Before anything reads the database. Where a folder is the store it is the
> truth, and a first paint from the browser's copy would be a board that
> changes under somebody a moment later.

That is still true and it is what the arrangement below is careful about. What
it overlooked is what the copy is: what the folder held when this browser last
read it, plus whatever was written here since. On the machine somebody last
worked on — which is most starts — it *is* the folder, and the wait bought
nothing.

## Decision

**1. Drawn from the copy; the folder read underneath.** `main.ts` restores the
handle (no file is opened, and `isStore()` needs it answered), calls
`pullFromFolder()`, then `start()`, and only then waits for the read. Measured
the same way: 40–55 ms to the board at 10 ms a call, four file-system calls
before it, the rest after.

**2. The copy is replaced only where the folder holds something else.** The
read compares before it writes — the ids, each Sammlung's name and stamp, each
layout's text and stamp, which is what a person sees and what the mirror
compares — inside the transaction that would write, so nothing lands between
the two. The same answers `false` and writes nothing: no clear, no put, no
backup scheduled. It compares *after* bringing the folder's records forward,
so a folder one version behind equals the copy the step already brought
forward instead of differing on every start until somebody edits.

**3. A difference is a reload.** `pullFromFolder()` answers whether it
replaced the copy, and every caller reloads on yes: `main.ts`, the watch, and
the store panel after adopting. The watch used to reload on every poll that
saw anything; it now reloads only when the read changed something. A reload
rather than redrawing in place because it was already the answer here — the
watch has always reloaded — and because a page drawn from a copy that has been
replaced has state in it (an open sheet, a selection, an editor's own memory)
that nothing would know to throw away.

**4. Nothing is written while it runs, and nothing after it replaced.** Every
write into the two stores a read replaces waits for it at its first line:
`writeLayout`, `createCollection`, `renameCollection`, `deleteCollection`,
`useCollection`, `replaceCollections`, `wipeEverything`.
`tests/unit/folder_read_window.test.ts` asks each by name. After a read that
did replace them the wait does not end: what is on screen was drawn from the
copy before, and the reload is on its way. That is also what answers bildhaft's
decision 3 here without a branch for it — a browser that holds nothing seeds a
first Sammlung on start, the seed is a write, so it waits for the folder; if
the folder had Sammlungen the seed never lands and the page reloads onto them.

**5. A read that could not reach the folder leaves the copy alone.** sicherung
answers an unreachable folder with no records and the status `stale`. The read
replaced the copy with that before; it now stops.

## What this does not do, and why

- **No banner, and no doors closed.** bildhaft says that the folder is being read
  after 400 ms and stops typing, picking and making new material while it reads,
  because its read could take minutes. This one is a second or two on a slow
  folder, a save is already debounced by a second, and a write that arrives
  meanwhile waits rather than failing. What is left is this: an edit made in
  that second, on a machine whose folder had changed elsewhere, goes when the
  page reloads. That is the watch's existing behaviour thirty seconds into any
  session, and it is no wider here.
- **A write that has already passed the gate when a read begins** — the watch's
  read, in the middle of an edit — can still be cleared by it. The read and the
  write are each one transaction, so neither is torn, and the mirror has already
  sent the write to the folder, so the next read brings it back. Closing it
  properly is a write funnel, as bildhaft's adr/0005 says of the same gap.
- **The folder is still read whole**, on every start. Nobody waits for it now.
  Reading only what changed needs the stamp outside the file, and that is
  sicherung's change to make.

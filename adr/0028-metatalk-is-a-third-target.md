# ADR 0028 — MetaTalk is a third Ziel, and the Form follows from the Ziel

**Status:** built · **Date:** 2026-12-11 · **Applies to:**
[`src/core/types.ts`](../src/core/types.ts), [`src/core/editor.ts`](../src/core/editor.ts),
[`src/data/migrations.ts`](../src/data/migrations.ts), [`src/data/metatalk.ts`](../src/data/metatalk.ts),
[`src/shell/`](../src/shell/), and every reader of `isApp` / `layout.metatalk`

Amends the comment on `Target` in `types.ts`. It does not change
[ADR 0026](0026-a-metatalk-vocabulary-is-read-and-written-back.md): a
MetaTalk vocabulary is still read and written back over itself.

## Context

`Target` answers two questions at once: which editor opens, and which device
the Sammlung is for. While there were two devices with two shapes of page,
the two answers were the same. MetaTalk broke that. Its pages are a Raster,
like the vorlaut-App's, so it became an `"app"` Sammlung with an optional
`metatalk` record beside it. Everything the MetaTalk writer cannot carry then
stayed on screen:

- the press-timing panel, the word-class colours, the first-column gap, and
  the voice with its promise that the next export speaks every key again;
- the word class and the crossed-out picture on a key;
- making a page the home page.

The MetaTalk writer reads none of these. Two controls actively break the
export. Changing the Raster makes the writer refuse. Un-sharing the Erste
Spalte makes it write an empty favourites page and put page keys in the
wrong cells.

Each of these is a separate `layout.metatalk` check, or a missing one. That
is twenty places that each have to remember MetaTalk exists.

## Decision

**The Ziel is stored.** `target: "diy" | "app" | "metatalk"`.
It is chosen when the Sammlung is made, or by the file it was imported from,
and it never changes.

**The Form is derived and never stored.** `shapeOf(target)` is `"five"` for
`diy` and `"grid"` for `app` and `metatalk`. The editor registry in
`core/editor.ts` is keyed by Form, so both Raster Ziele open the same editor.

**One table says what each Ziel offers.** `TARGETS[target]` in `core/targets.ts` lists:

- its Einstellungen panels;
- its Taste fields;
- its page actions;
- its exports;
- whether the Raster can change.

The shell and both editors ask the table and stop asking `layout.metatalk`.
A fourth Ziel is a new row, not a new search through the code.

**A migration step sets the Ziel on every stored Sammlung**
([ADR 0023](0023-a-step-may-rewrite-a-layout-and-leaves-the-stamp.md)):

- an `"app"` with a `metatalk` record becomes `"metatalk"`;
- nothing else moves. An absent `target` still reads as `"diy"`, so no
  DIY-Talker Sammlung is rewritten at all.

The same transform runs when a layout is read (`data/store.ts`) and when a
Sicherung comes in, so a copy pulled from the folder after the step reads
right too.

The `.mt40` importer writes `"metatalk"` from then on. A Sicherung coming in
runs through the same step.

**No backward compatibility.** An older copy of the editor that meets
`"metatalk"` may mount the wrong editor. That is accepted (the user's
decision, 2026-12-11). The editor is one program that updates itself, and
there is no second reader of `layout.json` to protect.

## What must not move

- **The two device formats.** `device_package.ts` and `app_package.ts` are
  not touched. The DIY-Talker's firmware and the vorlaut-App on the tablet
  see nothing.
- **Every export's bytes.** A test exports three fixed Sammlungen, with
  speech synthesis stubbed so the output is deterministic:
  - a MetaTalk one to `.mt40`;
  - a five-key one to the device `.obz`;
  - a vorlaut-App one to its package.

  It compares each file before and after the migration, and they must be
  identical. That is the proof that Bente's vocabulary, the DIY-Talker and
  the tablet still work. A vorlaut-App Sammlung keeps `"app"`: the
  migration changes nothing in it.

## Consequences

- `AppLayout.target` widens to `"app" | "metatalk"` rather than splitting
  the type; `isMetaTalk()` is the guard that also promises the records.
- `isApp` splits into `isGrid` (Form) and comparisons on `target` (Ziel).
  Each reader decides which of the two it meant. Most meant the Form.
- The Raster panel shows a MetaTalk Raster without offering to change it,
  and the Erste Spalte stays shared.
- „Never converted“ stays true: the Ziel is fixed. Leaving for another Ziel
  remains an export, and the export says what it loses.
- A vorlaut-App file comes back in as an `"app"` Sammlung
  (`src/data/app_package_read.ts`, decided 2026-12-11). Its pictures come back
  as the family's own, because the package holds them as pixels.
- The words are in [docs/glossary.md](../docs/glossary.md).

## Where the controls sit

Decided after the rest, and built on top of it:

- **The work head** reads `name · status · Exportieren · ⋯`. Exporting is the
  third slot's one whole-Sammlung act
  ([conventions §3.3](https://github.com/Lautstark/design/blob/main/docs/conventions.md)).
  The `⋯` keeps the Sammlung's settings and its delete.
  That diverges from §3.6, which puts the export first in the `⋯`: it was the
  entry used most, one press deeper than anything else on the line.
- **A page's acts** sit behind its own `⋯` beside its name: making it the
  start page (where the Ziel lets the editor choose) and deleting it. They
  were words in a row at the end of the page's head.
- **One export sheet for every Ziel.** At the top, the device the Sammlung is
  for, what its file becomes there, the options that device reads, and one
  button. Under a fold, „In ein anderes Format“, each card saying what is
  lost on the way. The options are those no editor needs:
  - DIY-Talker: how long it waits before it sleeps
    (`sleep_timeout_seconds`, read by the device all along and settable
    nowhere until now).
  - vorlaut-App: Bedienung, moved out of the Sammlung's settings.
  - MetaTalk: nothing; the iPad sets its own voice and timings.

  The talker's menu language stays among the settings: it is also the
  language that picks the Sammlung's voice while none is chosen, so it is
  not only the device's.

## Not decided here

- **Exporting single Seiten as a MetaTalk Seitenpaket.** That waits for one
  import on the iPad.

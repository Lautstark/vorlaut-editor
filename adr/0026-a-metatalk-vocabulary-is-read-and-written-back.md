# ADR 0026 — a MetaTalk vocabulary is read, and written back over itself

**Status:** built · **Date:** 2026-11-30 · **Applies to:**
[`src/data/metatalk.ts`](../src/data/metatalk.ts), [`src/data/zip.ts`](../src/data/zip.ts),
[`src/core/types.ts`](../src/core/types.ts), [`src/backend/local.ts`](../src/backend/local.ts),
[`src/shell/collectionExport.svelte.ts`](../src/shell/collectionExport.svelte.ts),
[`src/editor-app/Cell.svelte`](../src/editor-app/Cell.svelte), [`src/editor-app/buttonSheet.svelte.ts`](../src/editor-app/buttonSheet.svelte.ts)

## Context

One talker in the family is an iPad running MetaTalk. Its vocabulary leaves the
app as an `.mt40`: an ordinary zip of JSON, one `Page.json` per page, and a
page's own pictures and recordings beside it as `KP_<key>.png` and
`KA_<key>.caf`. MetaTalk also writes an `.mt50`, which is the same thing
encrypted. That one is not read, and the editor says so and asks for the
other; getting round a lock is not something this editor does.

A MetaTalk key knows far more than a button. It names a lexicon entry and its
word form, a word type, colours, a negation, a popup of related forms, and
fields nobody here has a meaning for. A button knows five things: what it
shows, what it says, its picture, its word class and what a press does.
(It now knows a sixth, its colour; see below.)
Mapping one onto the other and back would lose everything a button has no
field for, and the vocabulary that came back would not be the one that went
in.

## Decision

**The raw records travel beside the model.** Each button, page and the layout
carry the MetaTalk record they were read from, in an optional `metatalk`
field. Nothing in the editor reads it; only `src/data/metatalk.ts` does.

**Writing starts from the record and patches it.** For each button the adapter
reads the record again the way import did, and compares the two. Only what the
editor changed is written over the record:

- The text. A lexicon key whose text was edited becomes a key with its own
  text, since its term would say the old word, and its lexicon popup goes with
  it. A key that had its own text keeps its word type.
- What a press does. A link follows its page when the page is renamed. The
  bar's own controls have no MetaTalk key and are written as keys that speak.
- The picture. A METACOM symbol becomes its `picName`; anything else goes in the
  file as the key's own PNG.
- A recording is kept while the key says the same words, and is switched off
  once it does not.

An untouched vocabulary therefore comes out identical, by value, to the one
that went in. That is held by a unit test on a synthetic vocabulary, and was
checked on two real ones before landing.

**Two things a button says are not written.** Its word class is derived from
the key's word type and never the other way round: a word type names a lexicon
entry, and a class chosen here has no entry to name. A crossed-out picture has
no field in a MetaTalk key.

**The grid is the vocabulary's.** A Sammlung read from a 4x7 vocabulary is a
4x7 Sammlung, with the favourites as its first column. Export refuses a
Sammlung whose grid has changed since, rather than writing a file MetaTalk
would lay out differently.

**A key's colour is the one thing a button gains for MetaTalk** (2026-12-02).
MetaTalk colours keys by hand: a red key for quick phrases on the start page, a
light-blue row of articles, the cyan of a link. The person at the talker
finds keys by those colours, so a Sammlung that hides them is not the board
they will see. A button therefore carries `keyColor` (`"#rrggbb"`), read from
the key's `customColorString`, or from its `colorType` where that names one of
the three colours measured on Bente's talker (link cyan, a lighter cyan, a
light blue). The board draws it as the cell's fill whatever the Sammlung says
about word classes. An empty key's colour, which no button stands for, is
drawn too, and a button put into such a cell starts out wearing it. The sheet
offers a colour only on a MetaTalk Sammlung. Everywhere else colour stays the
word class, and a second colour would argue with it. Writing back follows the
rule above: an unchanged colour is not written. A changed one goes in by
`colorType` where MetaTalk has one for it, so a link stays MetaTalk's own
link, and spelled out otherwise.

**A copied button gets a new key id**, because MetaTalk keeps a key's files
under its id, and two keys with one id would share them.

## Consequences

- The `.mt40` is the export a MetaTalk Sammlung leads with; the others stay
  under "for something else".
- Editing the text of a lexicon key costs its popup of word forms. That is the
  price of the record being patched rather than understood, and the alternative
  is a lexicon this repository does not have and may not hold.
- A field MetaTalk adds in a later version travels through unchanged, without
  this adapter knowing its name.
- `src/data/zip.ts` can now read as well as write. It refuses encrypted members
  and unknown compression methods with `ZipUnreadable`, so an `.mt50` fails as
  itself and not as a damaged file.

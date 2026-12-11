// The questions backend.js names, answered without a server.
//
// There used to be a backend/server.js beside this that sent each of them to
// app.py. It was deleted with app.py rather than kept: a second implementation
// of the seam, still importable, still reading like working code, and every
// call in it pointing at a route that no longer answers. This one answers out
// of the browser instead - the content from store.js, the pictures from
// symbols.js and the package behind it, the tiles from tiles.js, the speech
// from the vendored @lautstark/stimmquelle, the board as a document from
// obf.js. Each was written and measured against the Python one at a time; this
// is the file where they stop being spare parts.
//
// Everything here is the destination rather than a stepping stone. runBuild()
// was the last exception - the build orchestration, which files to write, what
// to call them, what to throw away, lived in builder.py and threw here - and
// it is at the foot of this file now.

import { isGrid, isDiy } from "../core/types.js";
import type { AzureAsk, AzureState, Layout, OfferedVoice, Settings, VoiceList,
  WantedSettings } from "../core/types.js";
import * as obf from "../data/obf.js";
import { isBackup, readOneCollection } from "../data/backup.js";
import type { Backup, StoredSymbol } from "../data/backup.js";
import * as appPackage from "../data/app_package.js";
import * as devicePackage from "../data/device_package.js";
import * as metatalk from "../data/metatalk.js";
import { isAppPackage, readAppPackage } from "../data/app_package_read.js";
import { readZip, ZipUnreadable, zipBytes } from "../data/zip.js";
import { toBase64 } from "../data/base64.js";
import { bakeImage, bakeSound } from "../data/app_assets.js";
import { ENCODER_RATE } from "../data/opus.js";
import { DEVICE_SAMPLE_RATE } from "../data/audio_format.js";
import * as store from "../data/store.js";
import * as symbols from "../data/symbols.js";
/* Two facts about the device's format, out of device/layout_facts.ts.
 *
 * HASH_BYTES is how long the hash in a WAV's name has to be for layout.bin to
 * carry it, and DEFAULT_LANGUAGE is what the device labels itself in when it
 * has no number for the language it was given. The editor has to know both
 * because it writes a file a talker has to be able to read.
 *
 * There were four until 2026-08-27. renderSymbol() and TILE_SIZE were the
 * other kind - the one place the editor ran the device's own code - and
 * previewInto(), which stood below, was their only caller: a symbol drawn as a ScreenKey
 * draws it, so a pictogram could be judged at 15.21 mm. That picture is on the
 * loader page now, drawn from the tiles the compile has already made, and
 * adr/0013 is why. What is left here reads no pixels at all.
 *
 * What left with the device path (adr/0011) is renderLayoutBin() and every
 * *use* of a tile as a file: nothing here writes a t<hash>.bin, and nothing
 * here can reach a talker. They were imported out of loader/ until the split;
 * tests/unit/device_facts.test.ts is what holds the copy to the fixtures
 * now. */
import { DEFAULT_LANGUAGE, HASH_BYTES } from "../device/layout_facts.js";
import { reason } from "../core/errors.js";
import {
  asBlob, decodeWav, remember, shippable, displayName, keyFor,
  parseVoiceId, usePiperRuntime,
  listVoices as catalogueVoices,
  type OnnxModule,
  type SpokenStore,
  type Voice,
} from "@lautstark/stimmquelle/browser";
import { piperRuntime } from "@lautstark/stimmquelle/runtime";
import { LANGUAGES } from "../core/boot_data.js";

// What vorlaut asks the shared chain for. The rate is the device's; the fade
// and the tail pad are CONTRACT.md §2's permitted device extras, off unless
// asked for, and asked for here because of the MAX98357A. tts.py applies the
// same two - tests/test_browser_tts.py is what holds them together.
const VORLAUT = { rate: DEVICE_SAMPLE_RATE, fadeSec: 0.012, padSec: 0.06 };

/* Where a finished recording goes, so that the next ask for it is a read.
 *
 * adr/0016. The name is stimmquelle's - keyFor() is CONTRACT.md §3 and this
 * file no longer assembles it - and so is the storage, cacheStore(), in its own
 * database with the budget in data/store.ts. That is a choice of ours rather
 * than the package's: mitreden keeps its recordings as a library owned by a
 * sentence, and a package that decided for both would make one of them wrong.
 * data/store.ts holds the store because its wipeEverything() has to clear it.
 *
 * Two properties of this that are not obvious from the two lines:
 *
 *   * **The ▶ and the talker's export share every entry.** synthesise() and
 *     exportDevicePackage() both ask with VORLAUT, so they ask under the same
 *     name, so a carer who has listened to their Sammlung has already paid for
 *     its export. That is not a coincidence to be preserved by care - it is
 *     what §3 keying by *the options that decide how it sounds* means, and it
 *     would stop being true only if the two started asking for different
 *     audio, at which point they should be two entries.
 *   * **The app package does not share them**, because it asks at 24 kHz
 *     without the device's fade and pad - a different recording under a
 *     different name, correctly. adr/0016 weighs caching one master and
 *     deriving both instead, and says why that is a worse trade here.
 */
const kept: SpokenStore = store.spoken;

// The package does not drive piper by itself; the consumer says where the
// pieces are. Driving it directly - rather than through vits-web's predict() -
// is what makes de_DE-kerstin-low and en_US-john-medium speakable at all:
// vits-web cannot phonemise her and does not list him, and she is the one
// voice in the catalogue that is 16 kHz native, the device's own rate, so she
// alone reaches it without a resample. Configuring this reroutes every piper
// voice, and the package holds that safe: a voice that already spoke produces
// identical phoneme ids on either route, so nothing re-renders. What does move
// is the model cache - an OPFS directory of stimmquelle's rather than
// vits-web's - so the first sentence per voice after this re-downloads its
// 63 MB. That looks like a broken fetch and is not one.
//
// vits-web itself is gone with this: speak() routes every piper voice here the
// moment a runtime is configured, which made the usePiper() handover the kind
// of code this file exists to not have - importable, reading like a working
// path, and unreachable. The import map in index.html went with it; nothing
// imports a bare name from the browser any more.
//
// Three pieces, and stimmquelle now has an opinion about two of them:
// piperRuntime() fills in the phonemizer - the one npm package that ships it -
// and points wasmBase at the directory piperVendor() fills, defaulting both to
// `vendor/` off import.meta.env.BASE_URL so the repository name stays unwritten
// here. It also pins onnxruntime to one thread, which this file used to do for
// itself: threads want a cross-origin-isolated page and GitHub Pages sends none
// of the headers for one, so a pool sized off hardwareConcurrency only ever
// warned and fell back.
//
// The third piece stays a choice, and the package declines to make it. Where
// onnxruntime's module comes from is a fact about this product: the pinned CDN
// URL keeps the engine's weight off a bundle nobody pays for until somebody
// speaks, where mitreden bundles the same module because it promises to work
// offline. See src/types/cdn.d.ts for why that URL is pinned to the version
// piperVendor() copies binaries from - the module and the binaries beside the
// page have to be the same onnxruntime.
//
// base is passed rather than left to the package, which would rather default
// it and cannot here. Its default reads import.meta.env.BASE_URL through a
// local alias, and vite only substitutes that name written out in full, so the
// expression survives into the bundle and finds no env at run time. It falls
// back to "/", which is right in dev and wrong on Pages: the phonemizer would
// be fetched from /vendor/ on a site served at /vorlaut-editor/, and the first
// sentence would fail on a 404 that no test sees, because e2e stands the
// phonemizer chunk in and never loads the real files. Written out here, vite
// substitutes it at build time. mitreden hit the same edge and passes it too;
// it belongs back in stimmquelle, and this line can go when it lands there.
usePiperRuntime(piperRuntime({
  base: import.meta.env.BASE_URL,
  onnx: () => import(
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/esm/ort.wasm.min.js"
  ) as unknown as Promise<OnnxModule>,
}));

// --- The boards ---------------------------------------------------------------

// The list, and which of them is open. Straight through to store.ts, which is
// where the reasoning about ids, duplication and deletion lives - these are
// here because backend/index.ts is the whole list of ways the page reaches the
// outside, and a board list read around it would be a second door.
export const listCollections = store.readCollections;
export const createCollection = store.createCollection;
export const renameCollection = store.renameCollection;
export const deleteCollection = store.deleteCollection;
export const useCollection = store.useCollection;
// One Sammlung's layout without opening it, which is how the sidebar counts
// what is in the ones that are not on screen.
export const layoutOf = store.readLayoutOf;

// --- The layout --------------------------------------------------------------

/** The board in force, and a seed for the case where there is not one yet.
 *
 * app.py seeded content/ from example/ so that nobody met an empty screen. The
 * seed is still that idea, and it no longer lives here: what an empty board
 * looks like is the editor's answer - one set of four keys for the five-key
 * talker, something else entirely for whatever comes next - and this file
 * would have had to hold a `sets` array to say it. core/editor.ts's blank() is
 * where it comes from now, and core/save.ts passes it in.
 */
/* Always a layout, which the two returns below make true and the annotation
   says. `held` is only handed back when it has one, and the seeding write
   cannot conflict - writeLayout only conflicts against a truthy `expected` and
   this passes null - so `seeded.saved` is there. Without the annotation the
   inferred union carries `Layout | null | undefined` out to save.ts, where
   every use of it then has to re-ask a question this function already
   answered. */
export async function loadLayout(seed: Layout): Promise<{ layout: Layout; version: string | null }> {
  const held = await store.readLayout();
  if (held.layout) return { layout: held.layout, version: held.version };
  // Written rather than only returned, so that the stamp the page carries is
  // one the store agrees with. Handing back a layout that is not in there
  // would make the first save look like somebody else's write. The write also
  // mints the board this page has been editing all along without a name for.
  const seeded = await store.writeLayout(seed, null);
  return { layout: seeded.saved as Layout, version: seeded.version ?? null };
}

export async function saveLayout(layout, version) {
  return await store.writeLayout(layout, version);
}

/** What a read falls back to where the store holds no board at all.
 *
 * It used to be the seed - one set of four keys - and the two are not the same
 * thing. A seed is what a first visit is *given*, and giving one is a write;
 * the two readers below only want something with the right shape to walk, and
 * seeding a board as a side effect of exporting or building one would be a
 * board appearing in somebody's list because they pressed the wrong button.
 * An empty layout builds to "there are no sets" and exports to an empty
 * document, which is what is true. */
const NOTHING: Layout = { sets: [] };

// --- Symbols -----------------------------------------------------------------

/** Where a reference resolves to something drawImage will take.
 *
 * Three kinds, and they are not interchangeable. A METACOM reference is
 * resolved by the package, out of the folder somebody licensed, and never
 * copied anywhere. A plain file name is a picture kept in here. Anything that
 * resolves to nothing is not an error - the loader page draws its grey cross
 * when it compiles the tile. */
async function picture(reference) {
  if (!reference) return null;
  if (reference.startsWith("metacom:")) {
    // By name, not by id: the reference stores a name - the bare stem, or a
    // folder-qualified one ("PNG_ohne_Rahmen/ja") now that picks record which
    // rendering was chosen - while the provider's ids are paths into one
    // particular copy of the collection. imageUrl() with the name asked for a
    // path that never existed, so every metacom: key rendered its placeholder
    // - with the folder connected, the index built, and nothing anywhere
    // saying why.
    const url = await symbols.metacomImageByName(reference.slice("metacom:".length));
    return url ? await symbols.loadImage(url) : null;
  }
  const bytes = await store.getFile("symbols", reference);
  if (!bytes) return null;
  const url = URL.createObjectURL(new Blob([bytes]));
  try {
    return await symbols.loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function pickSymbol(choice) {
  // METACOM never gets here - picker.js keeps the reference and asks nobody,
  // which is the licence rule. This is the ARASAAC branch, and the download
  // that app.py used to do into symbols/ happens here into the store instead.
  //
  // `monochrome` asks for ARASAAC's greyscale rendering of the same pictogram
  // rather than the coloured one, and it is a different file for the reason
  // arasaacFile() gives. Nothing in the picker sets it: it is the start key's,
  // where a two-tone mapping is put over the picture and only holds on a
  // greyscale source.
  const mono = choice.monochrome === true;
  const url = mono ? await symbols.arasaacMonochromeUrl(choice.id)
                   : await symbols.imageUrl(choice.source, choice.id);
  if (!url) throw new Error(`${choice.source} has no picture for ${choice.id}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`ARASAAC answered ${response.status}`);
  const name = symbols.arasaacFile(choice.id, mono);
  await store.putFile("symbols", name, await response.arrayBuffer());
  return { symbol: name, label: choice.label || "" };
}

export async function uploadSymbol(file, name = file.name) {
  // The name is what somebody's file was called, made safe to be a key - see
  // safeName() in data/store.ts, which owns that rule because the key is its.
  //
  // Named apart from the bytes since the crop: a square cut out of a photo is
  // a Blob the page drew and carries no name, so the caller says what to call
  // it. The default keeps every other caller writing what it always wrote.
  const key = store.safeName(name);
  await store.putFile("symbols", key, await file.arrayBuffer());
  return { symbol: key };
}

/* previewInto() stood here, and it is on the loader page now - adr/0013.
 *
 * It drew a symbol the way a ScreenKey draws it, at the 15.21 mm a key really
 * is, while somebody was choosing the pictogram. What it cost was that the
 * editor ran the device's own tile pipeline, which is a repository boundary
 * away (adr/0012), and the two ways of keeping it here were a second Lanczos
 * implementation or the browser's own scaler - which differs from the device
 * by up to 29.5% of pixels in Chromium and 45.6% in Safari, and differs from
 * itself between the two. docs/split-crossings.md prices all three.
 *
 * What it cost to move is a longer loop, and that is not argued away: the
 * picture arrives after an export rather than at the moment of choosing. If it
 * is ever wanted back here, the argument to make is a measurement from users,
 * and the two options above are still the only ones there are. */

/** The symbol itself, out of wherever it lives.
 *
 * sourceBytes() resolves the reference and this puts it on screen: a reference
 * is a file in the store, or a name in a licensed collection the package
 * resolves, and neither is a path anybody can write down. The previous blob is
 * let go of on the way, or every render leaks one.
 *
 * **A different symbol empties the image at once**, before anything is read.
 * A cell is a seat on the grid rather than a button, so the element that drew
 * a page's picture is the element asked for the next page's, and it used to
 * keep the old one until the new one was ready. On a board of METACOM
 * references that was a second or more of the previous page's pictures under
 * this page's words - every cell, after every move between pages. An empty
 * cell for the moment the read takes is what a person can tell apart from a
 * wrong one. The same symbol asked again - every redraw asks - keeps what it
 * has, so an edit does not blink the board.
 *
 * **The bytes go onto the image as they are.** This drew the decoded picture
 * onto a canvas and encoded a PNG out of it, which is what previewInto() did
 * with the device's tile before it moved to the loader page (adr/0013) and
 * nothing here needs: the browser decodes the file itself, off the main
 * thread, and a canvas round trip per cell was most of the wait above.
 *
 * `signal` is how a caller says it no longer wants this answer. Resolving a
 * reference takes a store read or a folder walk, so a component asked for one
 * symbol and then another can see the first answer arrive second - and without
 * the signal it would put the earlier symbol on screen, under the later one's
 * name, or fire an `error` the component reads as the later one failing. A
 * withdrawn call touches the image no further than the emptying above: no src,
 * no event, and so no blob made for an image nobody is going to look at.
 */
export async function symbolInto(image, reference, signal?: AbortSignal) {
  if (image.dataset.symbol !== reference) {
    letGoOf(image);
    image.removeAttribute("src");
    image.dataset.symbol = reference;
  }
  const bytes = await sourceBytes(reference);
  if (signal?.aborted) return;
  if (!bytes) {
    letGoOf(image);
    image.removeAttribute("src");
    image.dispatchEvent(new Event("error"));
    return;
  }
  /* The new blob before the old one goes: revoking the URL an image is still
     showing is harmless once it has loaded, but there is no reason to find
     out whether it has. */
  const previous = image.dataset.blobUrl;
  const url = URL.createObjectURL(new Blob([bytes]));
  image.dataset.blobUrl = url;
  image.src = url;
  if (previous) URL.revokeObjectURL(previous);
}

/** Pictures somebody is likely to want next, read before they are asked for.
 *
 * A METACOM picture is two calls into the folder the first time it is shown -
 * the file's handle, then the file - and pictureHeld() below has the answer, so the
 * second time is no call at all. What that costs depends on the folder and not
 * on this page: measured with a stand-in folder whose calls each wait their
 * turn, a page of 23 pictures took 1.1 s at 20 ms a call and 2.2 s at 40 ms,
 * and a page seen before took 50-70 ms at either. Reported off a real folder
 * as one to five seconds on every page somebody had not opened yet - and
 * bildquelle measured its calls at around 30 ms each in the same household.
 *
 * So the editor names every page of the board, nearest first, and this reads
 * their pictures while nobody is waiting. **One at a time**, deliberately: a
 * folder whose calls queue would put a page somebody did open behind every
 * picture this had started, and one picture is the most a real request ever
 * waits behind. Withdrawn through `signal` the moment the page changes, so the
 * next page's own pictures go first and the reading ahead starts again from
 * there.
 *
 * Only `metacom:` references: a file in the store is one IndexedDB read away
 * whenever it is shown, and there is nothing to gain by asking for it early.
 * A reference that does not resolve is passed over, as the cell would pass it
 * over: this draws nothing and says nothing. */
export async function readAhead(references: readonly string[], signal: AbortSignal): Promise<void> {
  for (const reference of new Set(references)) {
    if (signal.aborted) return;
    if (!reference.startsWith("metacom:")) continue;
    // A folder that went away mid-read is the cell's to report, not this.
    await sourceBytes(reference).catch(() => null);
  }
}

/** The blob an image was showing, released and forgotten. */
function letGoOf(image): void {
  const url = image.dataset.blobUrl;
  if (url) URL.revokeObjectURL(url);
  delete image.dataset.blobUrl;
}


// --- Voices and speech -------------------------------------------------------

/* What to call an Azure voice when Azure cannot be asked.
 *
 * The friendly name in the list is `LocalName` out of the catalogue, which is
 * a network answer - and a network answer is exactly what is missing in the
 * one case this exists for: a stored key that has stopped working, and a row
 * that still has to say which voice the board is holding on to.
 *
 * displayName() cannot do it, and not by oversight. Its fallback cuts the
 * locale off at the FIRST dash, which is right for the piper stem it is meant
 * for - `de_DE-thorsten-medium`, whose locale carries an underscore - and
 * wrong for a ShortName whose locale carries the dash itself:
 * `de-DE-KatjaNeural` came out as `DE-KatjaNeural`, which is not a name.
 *
 * So this reads Azure's own convention, the same one stimmquelle's localeOf()
 * reads from the other end: a ShortName is `<lang>-<REGION>-<Name>`, and the
 * name is camel case with `Neural` stuck on it. Katja is Katja. The
 * multilingual ones keep the word, because "Jenny Multilingual" is a different
 * voice from Jenny and Azure's own DisplayName says so too. */
function azureName(model: string): string {
  const parts = model.split("-");
  const stem = (parts.length >= 3 ? parts.slice(2).join(" ") : model)
    .replace(/Neural$/, "");
  return stem.replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim() || model;
}

/* A voice's name from its id and nothing else - no key, no network, no
 * catalogue entry. Which backend minted the id decides how it is read, because
 * the two write names differently and only one of them is stimmquelle's own. */
function nameOf(id: string): string {
  if (!id) return "";
  const parsed = parseVoiceId(id);
  return parsed && parsed.backend === "azure"
    ? azureName(parsed.model) : displayName(id);
}

/* Which voice a Sammlung that has never been told anything speaks in.
 *
 * The *Sammlung's* language decides, not the page's. layout.language is what
 * travels in an export and becomes the byte the firmware indexes its menu by;
 * the language the editor happens to be written in is this browser's and is
 * kept in localStorage. Reading the wrong one of the two would make a German
 * carer's English board speak German.
 *
 * `recommended` is stimmquelle's pick for a language-and-gender slot, and this
 * is the one use there is for a flag this product deliberately never shows -
 * see OfferedVoice in core/types.ts, which keeps it out of what a row says,
 * and @lautstark/stimmquelle/voice-picker's factsOf(), whose own comment gives
 * the reason: the flag is that package's editorial pick inside its own piper
 * catalogue and is false for every cloud voice, so a badge would sit on two
 * rows and not on the several hundred an Azure key had just unlocked. It is used here and only here because
 * array order is not evidence: the catalogue opens with three German voices,
 * so an English Sammlung started in a German man's and stayed there, and of
 * the three Thorstens on offer order alone would hand somebody the 114 MB one.
 * Nothing says it and no row wears it - a starting point is not a verdict.
 *
 * The list is passed in rather than fetched, which is mitreden's shape for the
 * same function and is what lets the rule be tested apart from the catalogue
 * that happens to be shipped: in today's one the recommended voice also comes
 * first for both languages, so a test that fetched its own list would pass
 * whether or not the flag was read at all.
 */
export function defaultVoice(offered: readonly Voice[], language: string): string {
  const wanted = language || DEFAULT_LANGUAGE;
  const speaks = offered.filter((voice) => voice.lang === wanted);
  const pick = speaks.find((voice) => voice.recommended) ?? speaks[0] ?? offered[0];
  return pick ? `piper:${pick.id}` : "";
}

/* The shipped voices alone, deliberately, even where an Azure key is stored.
 * This answer goes into the name of every WAV, so it must not depend on a
 * network: a default that is there on one page load and gone on the next would
 * rename half the build. */
const startsOn = (language: string): string =>
  defaultVoice(shippable({ ownsInference: true }), language);

export async function listVoices(): Promise<VoiceList> {
  // shippable() rather than the whole catalogue: it drops what cannot speak
  // here, what may not be handed on at all, and what may be handed on only
  // with an attribution this interface does not render yet. The last one costs
  // a voice - de_DE-mls-medium is CC-BY - and that is the option doing its
  // job, not a bug. Pass { rendersAttribution: true } once the notices are on
  // screen; attributionsFor() in the catalogue is what would render them.
  //
  // ownsInference is the usePiperRuntime() call at the top of this file: the
  // runtime question is answered by this page itself now, not by what
  // vits-web could speak, and that is what puts Kerstin and John on offer.
  // It claims nothing about licences - that half is asked of every voice
  // either way, which is why mls still waits on its notice.
  const layout = (await store.readLayout()).layout;
  const chosen = layout && layout.voice ? layout.voice : "";
  const list: OfferedVoice[] = shippable({ ownsInference: true }).map((voice) => ({
    id: `piper:${voice.id}`,
    label: displayName(voice.id),
    language: voice.lang || "",
    ready: true,
    // The catalogue has carried these three all along; this map used to drop
    // them, and the picker could only ever show a name because of it.
    source: "piper" as const,
    gender: voice.gender || "",
    // Straight off the catalogue entry in hand rather than through
    // qualityOf(), which would re-derive from the id what this object is
    // already holding.
    quality: voice.quality || "",
    downloadBytes: voice.bytes || 0,
    needsKey: false,
    // Off the catalogue entry in hand, like the tier above it. This one is
    // worth saying out loud: it is the whole of what vorlaut knows about which
    // voice rushes a single word, and it must stay the whole of it. The moment
    // a model stem is compared against here, the catalogue has stopped being
    // the source and a second voice carrying the flag would show nothing.
    rushesFragments: voice.rushesFragments,
  }));

  // Azure's voices, when a key is stored. app.py listed them and this file
  // did not, so the key somebody typed into the sheet was kept, shown as
  // "set", and then never asked anything - the sheet offered piper alone and
  // the Azure section looked decorative. Failure adds nothing rather than
  // throwing: a wrong key or a network that is not there should cost the
  // Azure rows, not the whole list, and the key panel's own state line is
  // where a bad key gets talked about.
  const held = await store.readSettings(NO_SETTINGS);
  if (held.azureSecret && held.azureRegion) {
    try {
      for (const voice of await azureCatalogue(held.azureSecret, held.azureRegion)) {
        list.push({
          id: voice.id, label: voice.name, language: voice.lang || "", ready: true,
          // Nothing is fetched for a cloud voice; what it costs is the key and
          // a request per sentence, which is what needsKey says.
          source: "azure" as const, gender: voice.gender,
          // No tier: a quality tier is a piper model's file stem, and Azure
          // publishes nothing of the kind. Empty says so; a guess would not.
          quality: "",
          downloadBytes: 0, needsKey: voice.needsKey,
        });
      }
    } catch {
      // The rows stay absent from the LIST - a broken key must not cost the
      // piper voices. But absent-with-no-words was the whole of the bad UX:
      // somebody typed a wrong region and the page's only answer was a list
      // that looked exactly as if they had typed nothing. azureState() is
      // where the failure gets its words, and the settings sheet renders it.
    }
  }
  // Both names, because the page reads both and means different things by
  // them: `active` is what would speak if somebody pressed play now, `chosen`
  // is what stands in layout.json. Without a server they are the same value.
  // Returning only `active` left the settings sheet opening with nothing
  // ticked, because it reads `chosen` to decide.
  // chosenLabel travels with them because the page cannot work it out: naming
  // a voice is stimmquelle's business and this file is where stimmquelle is.
  // It is filled in whether or not the voice is on offer - the row that needs
  // it is precisely the one whose voice is missing from `list`.
  // The ladder, in the two names this seam has always had.
  //
  // `chosen` is what stands in layout.json and it never moves. A voice
  // somebody ticked on purpose outlives the key it needed going away and
  // coming back, which is why it is returned whether or not anything above
  // could offer it - the sheet draws it as a row of its own and says so.
  //
  // `active` is what would speak if somebody pressed play now, and a chosen
  // voice this machine cannot offer must not be it: the next recording would
  // fail rather than quietly fall back. So it falls to the language's default,
  // and a Sammlung that has never been told anything reaches that rung
  // directly.
  const offerable = !!chosen && list.some((voice) => voice.id === chosen);
  const active = offerable ? chosen : startsOn(layout?.language || "");
  return { voices: list, active, chosen, chosenLabel: nameOf(chosen),
           backend: "browser" };
}

// Piper's models arrive from a CDN on first use rather than being fetched
// ahead of time, so there is no job here to watch. The shape is kept because
// voices.js reads these fields; what changed is that the answer is always
// "nothing is running".
export async function voiceFetchState() {
  return { running: false, done: 0, total: 0, name: "", error: "", missing: 0 };
}

export async function startVoiceFetch() {}

export async function synthesise(text, voice) {
  // No voice named means the board's chosen one - the meaning "" always had.
  // app.py filled that in on the server, and this file forgot to when it took
  // over: every play press on a board without a voice went to the catalogue as
  // the empty string and came back as a refusal with no name in it.
  //
  // Through chosenVoice() rather than off the field, so that a layout nobody
  // has told anything speaks the same voice here as the build gives it. The
  // field alone left the empty case failing namelessly again the moment the
  // caller did not pass one.
  const board = (await store.readLayout()).layout;
  const chosen = voice || (board ? chosenVoice(board) : "");
  // The Azure key rides along whenever one is stored. speak() only reaches
  // for it on an azure: id, so for piper this is baggage it ignores - and
  // without it an azure: voice chosen in the sheet failed on every sentence.
  const held = await store.readSettings(NO_SETTINGS);
  // ownsInference rides in the options, never in VORLAUT: speak()'s licence
  // gate takes the runtime claim from its caller rather than inferring it,
  // so without this line Kerstin is refused at the door the sheet offered
  // her through. And VORLAUT is spread into the WAV fingerprint below, where
  // a new key would rename every recording ever made.
  const options = held.azureSecret && held.azureRegion
    ? { ...VORLAUT, ownsInference: true,
        azure: { key: held.azureSecret, region: held.azureRegion } }
    : { ...VORLAUT, ownsInference: true };
  // remember() rather than speak(): the same call with a lookup around it, so
  // that pressing ▶ twice on one key costs one synthesis. On an azure: voice
  // the second press was a billed round trip and on piper it was the model
  // again, for audio this browser had already made and thrown away.
  const { wav } = await remember(kept, text, chosen, options);
  return asBlob(wav);
}

// Azure's catalogue, memoised per key and region: one sheet-opening asks for
// it twice - once for the voice list, once for the state line - and Azure's
// answer does not change between the two. A new key clears it (writeSettings).
/** One cloud voice as the Azure branch keeps it: the same four facts the
 *  picker shows, minus the ones a cloud backend answers for by being one. */
interface CloudVoice { id: string; name: string; lang: string; gender: string; needsKey: boolean }

let azureCache: { stamp: string; voices: CloudVoice[] } | null = null;

async function azureCatalogue(key: string, region: string) {
  const stamp = `${region}\u0000${key}`;
  if (azureCache && azureCache.stamp === stamp) return azureCache.voices;
  const offered = await catalogueVoices({
    azure: { key, region, languages: [...LANGUAGES] },
  });
  const cloud = offered.filter((voice) => voice.source === "azure")
    .map((voice) => ({
      id: voice.id, name: voice.name, lang: voice.lang || "",
      gender: voice.gender || "", needsKey: voice.needsKey,
    }));
  azureCache = { stamp, voices: cloud };
  return cloud;
}

/** Whether Azure answers for a key and a region, in a shape the page can put
 * into words.
 *
 * This exists because its absence was the bad experience: a wrong region is a
 * hostname that does not resolve, the fetch threw, listVoices() swallowed it
 * so the piper voices survive - and the page's only signal was Azure rows
 * that silently were not there, under a panel saying "stored". Stored
 * describes this database. This describes whether the key works, which is
 * the only question the person typing it has.
 *
 * **`ask` is what lets the question be asked before the answer is stored.**
 * Without it this could only ever report on what had already been written, so
 * a mistyped region was a sentence one save too late - it was saved, and then
 * described. A pairing handed in is asked about as it stands; `key` absent
 * means the stored one, which is what an untouched field means on a page whose
 * key lives in a placeholder and is never read back into it. Nothing is
 * written here either way: this only asks.
 *
 * The code is for the text table to translate, not prose to print: the seam
 * stays wordless and the page owns the words, which is the rule bildquelle's
 * ProviderStatus set and the Release button learned the hard way. */
export async function azureState(ask?: AzureAsk): Promise<AzureState> {
  const held = await store.readSettings(NO_SETTINGS);
  const secret = ask?.key || held.azureSecret;
  const region = ask?.region || held.azureRegion;
  if (!secret || !region) {
    return { configured: false, ok: false, count: 0, code: "" };
  }
  try {
    const cloud = await azureCatalogue(secret, region);
    return { configured: true, ok: true, count: cloud.length, code: "" };
  } catch (error) {
    // A region that is not one is a hostname that never resolves - the fetch
    // fails as a TypeError before any status exists. A live region with a
    // wrong key answers, and stimmquelle relays Azure's refusal.
    const code = error instanceof TypeError ? "unreachable"
      : /rejected the key|401|403/.test(reason(error)) ? "refused"
      : "failed";
    return { configured: true, ok: false, count: 0, code };
  }
}

// --- Settings ----------------------------------------------------------------

const NO_SETTINGS: Settings = {
  azureKey: { set: false, hint: "" },
  azureRegion: "",
  metacom: { path: "", ok: false, count: 0, fixed: false },
  // ARASAAC until somebody says otherwise: it needs no licence and no folder,
  // so it is the only source a first visit can actually search.
  activeProvider: "arasaac",
};

export async function readSettings(): Promise<Settings> {
  const held = await store.readSettings(NO_SETTINGS);
  // METACOM is answered by the provider rather than by what was saved: the
  // folder is chosen in this browser and can go away between two visits, so a
  // stored "ok: true" would be a claim nobody checked.
  return {
    ...NO_SETTINGS,
    ...held,
    // A folder that is not there cannot be the source the picker offers. This
    // is not a preference being overridden - it is the only answer that is
    // true, and without it a METACOM chosen on another machine would leave the
    // picker with nothing to search at all.
    activeProvider: held.activeProvider === "metacom" && symbols.metacomReady()
      ? "metacom" : "arasaac",
    metacom: {
      path: symbols.metacomRoot() || "",
      ok: symbols.metacomReady(),
      count: symbols.metacomCount() || 0,
      fixed: false,
    },
  };
}

export async function writeSettings(wanted: WantedSettings): Promise<Settings> {
  const held = await store.readSettings(NO_SETTINGS);
  const next = { ...held };
  if (wanted.azureRegion !== undefined) next.azureRegion = wanted.azureRegion;
  if (wanted.sidebarOpen !== undefined) next.sidebarOpen = wanted.sidebarOpen;
  // Absent means "leave it alone", null means "clear it" - the same rule the
  // key below follows, so a save about the region cannot drop the rendering.
  if (wanted.metacomRendering !== undefined) {
    next.metacomRendering = wanted.metacomRendering;
  }
  if (wanted.activeProvider !== undefined) {
    next.activeProvider = wanted.activeProvider;
  }
  if (wanted.tabletAddress !== undefined) {
    next.tabletAddress = wanted.tabletAddress;
  }
  // An untouched field must not wipe the key - the same rule settings.js
  // follows on the way in. Which left removal with no door at all: this
  // branch only ever set, so a stored key was permanent until null became
  // the one explicit way to ask for its removal.
  if (wanted.azureKey) {
    next.azureKey = { set: true, hint: wanted.azureKey.slice(-4) };
    next.azureSecret = wanted.azureKey;
  } else if (wanted.azureKey === null) {
    next.azureKey = { set: false, hint: "" };
    delete next.azureSecret;
  }
  // A different key or region is a different Azure to ask.
  azureCache = null;
  await store.writeSettings(next);
  return await readSettings();
}

// --- The board as a document -------------------------------------------------
//
// obf.js is the converter, measured against obf.py document by document in
// tests/test_obf_js.py. What is left here is the two ends of it: where the
// layout comes from, and what the page is handed back.

/** The board as a .obz, ready to be downloaded.
 *
 * A Blob rather than bytes, because that is what the route answered with and
 * what settings.js hands to createObjectURL. References only: embedding the
 * symbols is an opt-in that only obf.py's command line ever passed, and it
 * needs a content type per file and a reader for content/symbols/ that this
 * has no caller for. Asked for it anyway, it says so rather than quietly
 * writing a document with no pictures in it and calling that the same thing.
 */
export async function exportBoard({ images = false } = {}) {
  if (images) {
    throw new Error(
      "Embedding the symbols in the export is not written here - obf.py's " +
      "--images does it, and nothing in the page asks for it.");
  }
  const held = await store.readLayout();
  return new Blob([await obf.exportObz(held.layout || NOTHING)],
                  { type: "application/zip" });
}

/**
 * The Sammlung as a Lautstark Board Package, for the Android viewer.
 *
 * The second door, and deliberately a door of its own: exchange/SPEC.md §5.2
 * requires that an export baking pixels not be the same function as the
 * talker's behind a flag, because the talker's guarantee is that it never
 * writes a symbol as pixels and a guarantee enforced by an argument is one
 * flag away from being untrue. exportBoard() above writes references and
 * refuses METACOM; this writes files and asks nobody, on the narrow permission
 * §5.2 sets out - a licensee preparing material for the person they support,
 * sideloaded onto that person's own device. The package says so: it goes out
 * with redistributable false.
 *
 * `missing` counts references that resolved to nothing. Not an error - a
 * package without a picture on one button is a working package, and §9.2 has
 * the viewer degrade that button rather than refuse the file - but it is worth
 * saying out loud, because the usual cause is a METACOM folder this browser
 * has not been given back yet, and the fix is one click away in the settings.
 */
/** How far the synthesis has got, and a way to stop it.
 *
 * Answering false stops the export before the next sentence. It is checked
 * before each one rather than after, so a stop between two clips costs the
 * one that was already running and nothing more. */
export interface PackageProgress {
  done: number;
  total: number;
  /** The sentence about to be spoken, or "" once there are none left. */
  text: string;
}

export async function exportAppPackage(
  onProgress?: (at: PackageProgress) => boolean | void,
): Promise<{ blob: Blob; missing: number } | null> {
  const list = await store.readCollections();
  const current = list.collections.find((one) => one.id === list.current);
  if (!current) throw new Error("There is no Sammlung open to export.");
  const layout = (await store.readLayout()).layout || NOTHING;

  /* §5.1 asked before anything is paid for, not only where it is enforced.
   *
   * buildAppPackage() refuses a mixed Sammlung, and it has to - the flag in
   * the manifest says which collection the package drew on, and there is no
   * honest answer for two. But that function is pure and runs last, so by the
   * time it refuses, every picture has been baked and every distinct sentence
   * synthesised: on a full tablet Sammlung that is hundreds of model
   * inferences or round trips to Azure, minutes of them, and then nothing to
   * show. The reading itself is a walk over the layout, so asking now costs a
   * walk and saves the lot.
   *
   * Not a second copy of the rule: the same function, called earlier. */
  appPackage.symbolSource(layout);

  // One bake per distinct reference and per distinct sentence, not per use:
  // the same picture on three keys is one member of the archive, and the same
  // sentence in two sets is synthesised once. The build does the same.
  const images = new Map<string, appPackage.BakedImage>();
  const sounds = new Map<string, appPackage.BakedSound>();
  let missing = 0;

  const voice = chosenVoice(layout);
  const held = await store.readSettings(NO_SETTINGS);
  // The 24 kHz §6 asks for, and none of the device's extras: fadeSec and
  // padSec are there so a class-D amplifier does not click or cut a syllable,
  // which is a fact about the board in the case and not about a tablet.
  const options = held.azureSecret && held.azureRegion
    ? { rate: ENCODER_RATE, ownsInference: true,
        azure: { key: held.azureSecret, region: held.azureRegion } }
    : { rate: ENCODER_RATE, ownsInference: true };

  // symbolPlaces() rather than references(): a picture and the same picture
  // crossed out are two files in the archive, and only this walker says which
  // places wanted which. pictureKey() is the name both ends file them under.
  for (const { reference, negated } of appPackage.symbolPlaces(layout)) {
    const key = appPackage.pictureKey(reference, negated);
    if (!reference || images.has(key)) continue;
    const source = await picture(reference);
    if (!source) { missing++; continue; }
    images.set(key, await bakeImage(source, { negated }));
  }

  // Without a voice there is nothing to record, and that is a normal package
  // rather than a broken one: §9.2 says a board built for text to speech is
  // not degraded, and the viewer speaks it with its own voice.
  //
  // The list is taken before the loop rather than walked inside it, and that
  // is what `total` below is for: on a full tablet Sammlung this is hundreds
  // of syntheses, each a model inference or a round trip to Azure, and a
  // minutes-long wait behind a status line that says one thing at the start is
  // indistinguishable from a page that has died. What the caller does with the
  // number is its own business; what this owes is a number.
  const wanted = voice ? [...new Set(appPackage.spokenTexts(layout))] : [];
  for (const [done, text] of wanted.entries()) {
    // Stopping is somebody deciding not to, which is not a failure and must
    // not read as one - the same rule this repository already keeps for a
    // dismissed dialog. So it is a value rather than a throw, and the caller
    // says "nothing was written" rather than showing an error.
    if (onProgress?.({ done, total: wanted.length, text }) === false) return null;
    const spoken = await remember(kept, text, voice, options);
    /* The samples out of the WAV rather than off the synthesis.
     *
     * speak() hands back `samples` beside `wav` - the same audio before the
     * 16 bit quantisation - and this line used to encode Opus from those. A
     * cache hit has no such thing: what was kept is a file. Reading the file
     * on both paths is the only honest answer, because a cache that returns
     * different audio from a miss is worse than no cache at all - it would be
     * a Sammlung whose recordings differ depending on whether somebody had
     * played them first.
     *
     * What it costs is one quantisation to 16 bit before the encoder, and that
     * is what adr/0008's diagram already draws: the master is *kept*, and a
     * kept master is a file. 16 bit puts its noise floor around -96 dBFS,
     * which is some sixty decibels below anything Opus leaves at 24 kbit/s. */
    sounds.set(text, await bakeSound(decodeWav(spoken.wav).samples));
  }
  onProgress?.({ done: wanted.length, total: wanted.length, text: "" });

  const pkg = appPackage.buildAppPackage({
    collection: current, layout, images, sounds, voice,
  });
  return {
    blob: new Blob([await appPackage.packageBytes(pkg)], { type: "application/zip" }),
    missing,
  };
}

/** The voice this layout is spoken in.
 *
 * An empty entry is not an error but the normal case for a fresh Sammlung, and
 * defaultVoice() is what answers then - see the note there for why the
 * Sammlung's language is the one that asks and why the network is not. */
function chosenVoice(layout: Layout): string {
  if (layout.voice) return layout.voice;
  // The same answer the settings sheet marks, from the same helper - the two
  // disagreeing would mean the row saying "picked for this collection's
  // language" and the export speaking somebody else.
  return startsOn(layout.language || "");
}

/** The bytes as an array with a buffer of its own.
 *
 * speak() answers with a view, and a view that does not cover its whole buffer
 * would carry whatever else is in that buffer into the archive. A view that
 * already covers its own is handed over as it stands.
 *
 * This was owned() in the build, where the store took the buffer; here the
 * package takes the array. Same rule, one step earlier. */
function ownBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes
    : bytes.slice()) as Uint8Array<ArrayBuffer>;
}

/**
 * What a spoken sentence's WAV is called.
 *
 * The name is for what goes *into* the synthesis rather than for what comes
 * out: text, voice, and every option that changes how it sounds. Neither the
 * Azure key nor ownsInference is in it - both say who may ask, not how the
 * sentence sounds, and rotating a key must not rename a device's worth of
 * audio. keyFor() drops them for us, which is one fewer rule kept by hand.
 *
 * **The payload is stimmquelle's since 2.8.0, and it was wrong before.**
 * CONTRACT.md §3 has specified these six inputs since 1.0.0 and this file
 * assembled them itself, omitting §3.4 - the engine version - entirely. A
 * change of runtime would have produced audio the old names claimed to
 * describe, which is exactly the case §3's "Two engines do not share a cache"
 * is written against. It never bit because nothing here reads a name back;
 * it would have bitten the day this page grew a cache. mitreden had the
 * mirror-image error in its own copy. Neither is assembling it any more.
 *
 * It used to matter that this was knowable *before* the synthesis was paid
 * for, because a rebuild looked in the `data` store for a file under this name
 * and skipped the model inference if one was there. There is no store and no
 * build now (adr/0011), so the reuse it bought is gone and what is left is the
 * part that was always load-bearing: HASH_BYTES * 2 hex characters after an
 * `a`, which is the only shape layout.bin can carry a name in. The compiler on
 * the other side reads the name out of the package rather than deriving it, so
 * this function is the only opinion about it that exists.
 *
 * Cutting to HASH_BYTES is ours to do: §3 makes the length a per-product
 * choice, on the grounds that no two products share a cache directory.
 */
async function audioName(text: string, spokenBy: string): Promise<string> {
  return `a${(await keyFor(text, spokenBy, VORLAUT)).slice(0, HASH_BYTES * 2)}.wav`;
}

/**
 * The Sammlung as the talker's own .obz - the third export door.
 *
 * A door of its own and not a flag, for the reason exchange/SPEC.md §5.2 gives
 * and exportAppPackage() above repeats: a guarantee enforced by an argument is
 * one flag away from being untrue. Three functions write .obz here and
 * adr/0010 is why they stay three. data/device_package.ts is the format and
 * its four form rules; this is the half that needs the browser.
 *
 * **This is now the only thing that reaches a talker, and that changed what it
 * is.** adr/0010 wrote it as an artefact that *recorded* a build: the WAVs
 * came out of the `data` store under the names audioName() had given them,
 * instantly, and the export refused to run at all unless there was a current
 * build to write down - because a file claiming to be a talker's contents
 * while holding audio that talker had never had was the one thing it must not
 * do. adr/0011 turned that relationship round. There is no build in this page
 * any more; the file is not a record of what is on a talker, it is the input a
 * talker is given, and loader/ is what turns it into what the device reads.
 *
 * So it synthesises, and it needs the progress and the stop the app package
 * needs and for the same reason: every distinct sentence is a model inference
 * or a round trip to Azure, and a Sammlung of twenty pages is up to eighty of
 * them.
 * What it costs is that the export is no longer instant. What it buys is that
 * a Sammlung can be written out the moment it is finished, by somebody who has
 * never seen a cable, and the file is complete on its own.
 *
 * `missing` counts pictures that resolved to nothing - usually a METACOM
 * folder this browser has not been given back yet. Not an error: the compiler
 * draws its grey cross for those, so a file carrying the same gap is honest
 * about the same device, and loader/ says which keys they are.
 */
export async function exportDevicePackage(
  onProgress?: (at: PackageProgress) => boolean | void,
): Promise<{ blob: Blob; missing: number } | null> {
  const list = await store.readCollections();
  const open = list.collections.find((one) => one.id === list.current);
  if (!open) {
    throw new Error("There is no Sammlung open to export.");
  }
  const held = await store.readLayout();
  const layout = held.layout || NOTHING;
  if (!isDiy(layout)) {
    throw new Error(
      "This export is the five-key talker's. A tablet Sammlung has no sets " +
      "and nothing a talker could show, so there would be nothing to write.");
  }

  const voice = chosenVoice(layout);
  const plan = devicePackage.devicePlan(layout, voice);

  // Every distinct reference once, all five keys alike. DevicePlan keeps the
  // page key beside the four the file calls slots - the format's own shape,
  // see DeviceSet - so both are walked here; on the device it is a tile like
  // any other.
  const sources = new Map<string, devicePackage.DeviceSource>();
  let missing = 0;
  const references = new Set<string>();
  for (const set of plan.sets) {
    if (set.key.symbol) references.add(set.key.symbol);
    for (const slot of set.slots) if (slot.symbol) references.add(slot.symbol);
  }
  for (const reference of references) {
    const bytes = await sourceBytes(reference);
    if (!bytes) { missing++; continue; }
    sources.set(reference, {
      key: await devicePackage.digest(bytes),
      bytes,
      contentType: devicePackage.sniffImageType(bytes),
    });
  }

  /* Without a voice there is nothing to record, and that is a normal Sammlung
   * rather than a broken one - every key is simply silent, which is what
   * layout.bin's per-slot flag is for and what loader/ says out loud when it
   * checks the file.
   *
   * The list is taken before the loop rather than walked inside it, and that
   * is what `total` is for: a wait behind a line that says one thing at the
   * start and nothing after is indistinguishable from a page that has died. */
  const sounds = new Map<string, devicePackage.DeviceSound>();
  const settings = await store.readSettings(NO_SETTINGS);
  // ownsInference for the reason synthesise() states it, and like the key it
  // stays out of the fingerprint payload above: both say who may ask, not how
  // the sentence sounds.
  const options = settings.azureSecret && settings.azureRegion
    ? { ...VORLAUT, ownsInference: true,
        azure: { key: settings.azureSecret, region: settings.azureRegion } }
    : { ...VORLAUT, ownsInference: true };

  /* Every sentence the package will carry a recording for, and the page key's
   * is one of them.
   *
   * It was not, and that was the last place the fifth key was still assumed to
   * be silent: writeDevicePackage() has put a sound behind it since it gained
   * a voice, so a key set to say a word got a `sound_id` naming a recording
   * nothing had synthesised. Asked the way that writer asks it - a key whose
   * `does` is "go" says nothing, so recording its word would be a file the
   * device can never play. The four are taken unconditionally because that is
   * what the writer does with them. */
  const spoken = voice
    ? [...new Set(plan.sets.flatMap((set) => [
        ...(set.key.does === "go" ? [] : [set.key.text]),
        ...set.slots.map((slot) => slot.text),
      ]).filter(Boolean))]
    : [];
  for (const [done, text] of spoken.entries()) {
    // Stopping is somebody deciding not to, which is not a failure and must
    // not read as one - the same rule this repository keeps for a dismissed
    // dialog. So it is a value rather than a throw, and the caller says
    // "nothing was written" rather than showing an error.
    if (onProgress?.({ done, total: spoken.length, text }) === false) return null;
    const said = await remember(kept, text, voice, options);
    sounds.set(text, {
      name: await audioName(text, voice), bytes: ownBytes(said.wav),
    });
  }
  onProgress?.({ done: spoken.length, total: spoken.length, text: "" });

  // Which Sammlung this is and what it is called, both of which the file used
  // to leave behind. The name survived only as the download's filename, and
  // nothing at all carried the identity - so on a talker holding several
  // collections, every export was the same file under the same menu entry.
  // See ext_lautstark_package_id in data/device_package.ts.
  const pkg = devicePackage.buildDevicePackage({
    layout, voice, sources, sounds,
    collection: { id: open.id, name: open.name },
  });
  return {
    blob: new Blob([await devicePackage.devicePackageBytes(pkg)],
                   { type: "application/zip" }),
    missing,
  };
}

/**
 * A reference as the bytes behind it, rather than as something drawImage takes.
 *
 * picture() above answers with a decoded image because that is what the tile
 * renderer wants. This export wants the source itself - form rule 1 in
 * data/device_package.ts - so it goes one step earlier: the store holds the
 * file somebody downloaded or uploaded, and a METACOM reference resolves to a
 * URL in the folder they licensed, which is fetched rather than drawn.
 *
 * Reading METACOM pixels into a file is the narrow case exchange/SPEC.md §5.2
 * blesses by name - a licensee preparing material for the person they support,
 * sideloaded onto that person's own device. It is the case the device build
 * has been since the day the device worked: picture() resolves the same
 * reference out of the same folder and renderSymbol() puts it in a t<hash>.bin
 * that goes down the cable. This writes the same pixels to the same person's
 * talker by way of a file they can keep.
 */
async function sourceBytes(reference: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!reference) return null;
  if (reference.startsWith("metacom:")) {
    const name = reference.slice("metacom:".length);
    const folder = folderNow();
    const known = pictureHeld(folder, name);
    if (known) return known;
    const url = await symbols.metacomImageByName(name);
    if (!url) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const bytes = new Uint8Array(await response.arrayBuffer());
      holdPicture(folder, name, bytes);
      return bytes;
    } catch {
      // A blob: URL the provider has since revoked, or a folder whose
      // permission lapsed between the plan and this line. Counted as missing,
      // which is what the build calls the same thing.
      return null;
    }
  }
  const bytes = await store.getFile("symbols", reference);
  return bytes ? new Uint8Array(bytes) : null;
}

/* METACOM pictures already read, by name, as the bytes the folder gave.
 *
 * The provider keeps four hundred of its own and lets the oldest go first,
 * however recently it was shown - which is right for a picker and wrong for a
 * board. Bente's has 119 pages and 1,496 different pictures, 14.7 MB of them:
 * reading the whole board ahead put out the page on screen before it was
 * half done, and a page visited twice paid the folder twice. So the board's
 * pictures are kept here, all of them, up to KEEP_BYTES - five times that
 * board - and past it the one shown longest ago goes first.
 *
 * In memory and nowhere else, for as long as the page is open: the same
 * pixels the provider already holds as blob: URLs, held a second way. A
 * different folder, or the same one let go of or read again, is a different
 * `folderNow()` and starts this over, so no picture outlives the folder it
 * was read from - the rule bildquelle keeps for its own URLs. */
const KEEP_BYTES = 64 * 1024 * 1024;
const held = new Map<string, Uint8Array<ArrayBuffer>>();
let heldBytes = 0;
let heldFor = "";

/** Which folder is connected, as a string that changes when it does. */
const folderNow = (): string =>
  symbols.metacomReady() ? `${symbols.metacomRoot()}\n${symbols.metacomCount()}` : "";

function pictureHeld(folder: string, name: string): Uint8Array<ArrayBuffer> | undefined {
  if (folder !== heldFor) return undefined;
  const bytes = held.get(name);
  if (!bytes) return undefined;
  held.delete(name);             // to the back: shown just now
  held.set(name, bytes);
  return bytes;
}

function holdPicture(folder: string, name: string, bytes: Uint8Array<ArrayBuffer>): void {
  // Read from a folder that has since gone: not this folder's picture.
  if (!folder || folder !== folderNow()) return;
  if (folder !== heldFor) {
    held.clear();
    heldBytes = 0;
    heldFor = folder;
  }
  const before = held.get(name);
  if (before) heldBytes -= before.byteLength;
  held.set(name, bytes);
  heldBytes += bytes.byteLength;
  for (const [oldest, gone] of held) {
    if (heldBytes <= KEEP_BYTES) break;
    held.delete(oldest);
    heldBytes -= gone.byteLength;
  }
}

/** What a file on the way in turned out to hold. */
export interface ReadFile {
  layout: Layout;
  /** The name the file carried for this Sammlung, or "" when it carried none -
   *  and then the caller uses the file's own name. An .obz names every board
   *  in it and the document not at all, so it is always "" from that half; a
   *  Sicherung names the Sammlung, which is a better name than
   *  "sicherung-2026-08-26". */
  name: string;
  /** Pictures the file brought that this browser may be missing. Data, not a
   *  write: see below. */
  symbols: StoredSymbol[];
}

/** An .obf, an .obz or a Sicherung of one Sammlung on the way in, as a layout.
 *
 * Deliberately does not save it: replacing what somebody has is a decision, and
 * this is the reading half. That holds for the pictures too, which is why they
 * come back as bytes rather than going into the store here - data/backup.ts's
 * addSymbols() is the writing half and the shell runs it once the Sammlung has
 * landed, so an import that fails leaves nothing behind.
 *
 * Two formats through one door because there is one act. "Read this file and
 * put what is in it beside my Sammlungen" is what somebody is doing, and which
 * of three shapes their file happens to be is not a question they should have
 * to answer by picking a different button. The whole-library Sicherung is the
 * other act and keeps its own button, in the Daten panel, behind the question
 * that says what it replaces.
 */
export async function importBoard(file): Promise<ReadFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name || "This file";
  // "PK", where every zip starts and no JSON does - obf.importObz sniffs the
  // same two bytes for the same reason, and a Sicherung is JSON.
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // Not JSON at all. Fall through: obf.importObz answers for a broken file
      // in the words the format has for it, and a second message here would be
      // this function guessing which half the person meant.
    }
    if (isBackup(parsed)) return readOneCollection(parsed as Backup);
  } else {
    const vocabulary = await readVocabularyFile(bytes);
    if (vocabulary) return vocabulary;
    const tablet = await readAppPackageFile(bytes);
    if (tablet) return tablet;
  }
  return { layout: await obf.importObz(bytes, name), name: "", symbols: [] };
}

/** A zip that is a MetaTalk vocabulary, as a tablet Sammlung - or null for
 *  any other zip, which is then an .obz's to answer for.
 *
 *  An encrypted zip is the exception and is refused here rather than passed
 *  on: an .obz is never encrypted, and an .mt50 is - so "is not a readable
 *  .obz" would be the wrong file's reason. */
async function readVocabularyFile(bytes: Uint8Array<ArrayBuffer>): Promise<ReadFile | null> {
  let members: Map<string, Uint8Array<ArrayBuffer>>;
  try {
    members = await readZip(bytes);
  } catch (error) {
    if (error instanceof ZipUnreadable && error.reason === "encrypted") throw error;
    return null;
  }
  if (!metatalk.isVocabulary(members)) return null;
  // A talker's "heizungsw" read as the folder's "heizungSW" where the folder
  // has it; with no folder connected yet every name stays as the talker wrote
  // it, and metacomImageByName() still finds the picture to draw.
  const read = metatalk.readVocabulary(members, symbols.metacomLibraryName);
  return {
    layout: read.layout,
    name: read.name,
    symbols: read.pictures.map(({ name, bytes: data }) => ({ name, data: toBase64(data) })),
  };
}

/** A zip that is a vorlaut-App package, as a Raster Sammlung - or null for any
 *  other zip. Asked after the MetaTalk question and before the talker's,
 *  because the talker's reader takes every .obz it is handed and refuses this
 *  one for having more than five keys on a page. See app_package_read.ts. */
async function readAppPackageFile(bytes: Uint8Array<ArrayBuffer>): Promise<ReadFile | null> {
  let members: Map<string, Uint8Array<ArrayBuffer>>;
  try {
    members = await readZip(bytes);
  } catch {
    return null;
  }
  if (!isAppPackage(members)) return null;
  const read = readAppPackage(members);
  return {
    layout: read.layout,
    name: read.name,
    symbols: read.pictures.map(({ name, bytes: data }) => ({ name, data: toBase64(data) })),
  };
}

/**
 * A picture as MetaTalk draws a key's own: a PNG of KEY_PICTURE's size - or null.
 *
 * MetaTalk takes PNG only, and anything else was counted missing until
 * 2026-12-03: every photo somebody had chosen, because a phone takes JPEGs and
 * an iPhone's HEIC has been made a JPEG when it is chosen since
 * shell/pieces/Pick.svelte learnt to. Then the PNG went at the size it was
 * uploaded, and MetaTalk draws a picture at its pixel size, so a photo covered
 * the talker's whole page.
 *
 * So every picture is drawn again, a PNG too: fitted into 133x111 with its
 * proportions kept, centred, on white, because a transparent margin would show
 * the key's colour around a photo that has none of its own. A picture smaller
 * than that is enlarged to fill it, as MetaTalk's own are drawn to fill it.
 *
 * A HEIC kept from before the picker converted them is the one this browser
 * cannot draw outside Safari. It goes through the same converter the picker
 * uses, fetched only when one turns up. What neither can read - a damaged file
 * - stays missing, and the status line counts it.
 */
async function keyPicture(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  const drawn = await drawnForKey(new Blob([bytes]));
  if (drawn) return drawn;
  try {
    const { isHeic, heicTo } = await import("heic-to");
    const blob = new Blob([bytes]);
    if (!(await isHeic(blob as File))) return null;
    return await drawnForKey(await heicTo({ blob, type: "image/png" }));
  } catch {
    return null;
  }
}

async function drawnForKey(blob: Blob): Promise<Uint8Array<ArrayBuffer> | null> {
  const url = URL.createObjectURL(blob);
  try {
    const image = await symbols.loadImage(url);
    const { width, height } = metatalk.KEY_PICTURE;
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const [drawWidth, drawHeight] = [image.naturalWidth * scale, image.naturalHeight * scale];
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return png ? new Uint8Array(await png.arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The open Sammlung as the MetaTalk vocabulary it was read from, edits and all.
 *
 * Only a Sammlung that came out of an .mt40 has one: what makes a vocabulary
 * MetaTalk's is mostly the parts the editor never shows - the lexicon behind a
 * key, the base vocabulary it sits on - and those come from the file it was
 * read from (data/metatalk.ts). Pictures are written as MetaTalk names where
 * they are METACOM and as files beside the key otherwise; `missing` counts the
 * ones that could be neither, for the same reason exportAppPackage() counts.
 */
/** Some Seiten of the open MetaTalk Sammlung as a page package. */
export async function exportPagePackage(pageIds: readonly string[]): Promise<{ blob: Blob; missing: number }> {
  const layout = (await store.readLayout()).layout;
  if (!layout || !isGrid(layout)) {
    throw new metatalk.MetaTalkRefused("not-from-metatalk", "this is not a tablet Sammlung");
  }
  const written = await metatalk.writePagePackage(layout, pageIds, async (reference) => {
    const bytes = await sourceBytes(reference);
    return bytes && await keyPicture(bytes);
  });
  return {
    blob: new Blob([await zipBytes(written.members)], { type: "application/zip" }),
    missing: written.missing,
  };
}

export async function exportVocabulary(name: string): Promise<{ blob: Blob; missing: number }> {
  const layout = (await store.readLayout()).layout;
  if (!layout || !isGrid(layout)) {
    throw new metatalk.MetaTalkRefused("not-from-metatalk", "this is not a tablet Sammlung");
  }
  const written = await metatalk.writeVocabulary(layout, name, async (reference) => {
    const bytes = await sourceBytes(reference);
    return bytes && await keyPicture(bytes);
  });
  return {
    blob: new Blob([await zipBytes(written.members)], { type: "application/zip" }),
    missing: written.missing,
  };
}

/* A MetaTalk vocabulary (.mt40) in as a tablet Sammlung, and back out again.
 *
 * MetaTalk is the AAC app on a talker iPad. Its vocabularies are zips of JSON:
 *
 *     Package/packageInfo.json                       which vocabulary, which grid
 *     Package/Vocab_<id>/Vocab.json                  the pages, by id and name
 *     Package/Vocab_<id>/Page_<id>/Page.json         one page: its keys, row-major
 *     Package/Vocab_<id>/Page_<id>/KA_<key>.caf      a key's own recording
 *     Package/Vocab_<id>/Page_<id>/KP_<key>.png      a key's own picture
 *
 * A "4x7" vocabulary is four rows of seven, and the first column is the page
 * called `_Favorites`, which MetaTalk keeps on screen on every page - what
 * AppLayout.firstColumn is. The other pages hold four rows of six. A key links
 * to another page by that page's *name*.
 *
 * **Only .mt40.** The .mt50 that MetaTalk exports is the same zip encrypted
 * with a key built into the app, and this module does not open it: readZip()
 * refuses an encrypted member, and the shell says why.
 *
 * **The mapping keeps what it cannot show** - core/types.ts's MetaTalkVocab
 * says why and what. The rule writing back follows from it: a key starts as the
 * record it was read from, and only what was edited is written over it. So a
 * lexicon key keeps its word type and its grammar popup until somebody changes
 * its text, and then it becomes a key with text of its own, which is what
 * MetaTalk itself does to a key whose text is typed over.
 *
 * Pure: no store, no fetch, no page. backend/local.ts does the reading and the
 * writing of files and hands this the bytes.
 */
import type {
  Act, AppButton, AppLayout, AppPage, GridSize, MetaTalkPage, MetaTalkRecord,
} from "../core/types.js";
import { fromBase64, toBase64 } from "./base64.js";
import type { ZipMember } from "./zip.js";

export const PACKAGE_INFO = "Package/packageInfo.json";
const FAVORITES = "_Favorites";
const MAIN = "_MAIN";
/** MetaTalk's word for "nothing here": no text, no picture, no target. */
const NONE = "@";

/** Why a vocabulary could not be read or written. The shell turns the code
 *  into words; the detail is for whoever reads the console. */
export class MetaTalkRefused extends Error {
  constructor(
    readonly code: "damaged" | "grid" | "not-from-metatalk" | "no-pages",
    detail: string,
  ) {
    super(`MetaTalk: ${detail}`);
    this.name = "MetaTalkRefused";
  }
}

type Members = ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
type Bytes = Uint8Array<ArrayBuffer>;

/** Whether a zip is a MetaTalk vocabulary rather than some other archive. */
export const isVocabulary = (members: Members): boolean => members.has(PACKAGE_INFO);

// --- Reading a record without trusting it -------------------------------------

const isRecord = (value: unknown): value is MetaTalkRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const record = (value: unknown): MetaTalkRecord => (isRecord(value) ? value : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
/** A text field where MetaTalk writes "@" for empty. */
const shown = (value: unknown): string => {
  const it = text(value);
  return it === NONE ? "" : it;
};
/** MetaTalk writes its enums as `{"rawValue": n}`. */
const rawValue = (value: unknown): number => {
  const it = record(value).rawValue;
  return typeof it === "number" ? it : 0;
};

function json(members: Members, name: string): MetaTalkRecord {
  const bytes = members.get(name);
  if (!bytes) throw new MetaTalkRefused("damaged", `${name} is missing`);
  try {
    return record(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw new MetaTalkRefused("damaged", `${name} is not JSON`);
  }
}

const jsonMember = (name: string, value: unknown): ZipMember => ({
  name, data: new TextEncoder().encode(JSON.stringify(value)),
});

/** "4x7" as a grid. MetaTalk counts the favourites column; so does GridSize. */
function gridOf(format: string): GridSize {
  const match = /^(\d+)x(\d+)$/.exec(format);
  if (!match) throw new MetaTalkRefused("grid", `format "${format}" is not rows x columns`);
  return { rows: Number(match[1]), columns: Number(match[2]) };
}

// --- One key -------------------------------------------------------------------

/** What pressing a key does: MetaTalk's actionType. */
const ACTION = { empty: 0, speak: 1, go: 3, speakAndGo: 4 } as const;

/** colorType 10: read as the link cyan, and never written.
 *
 *  It was taken for MetaTalk's link colour and given to every new link. MetaTalk
 *  Pro SE draws it as a plain white key: a link on one of Bente's pages
 *  carries 10 and no colour of its own, and is white on the talker
 *  (2026-12-03). MetaTalk's own Silben.4x7 never uses 10 for a link - its links
 *  are colorType 3, or colorType 0 with the cyan spelled out as "D9FFFFFF". So a
 *  link's cyan is written that second way, and a key read with 10 leaves with
 *  it too (keyFor()), whether or not anybody touched its colour. */
const LINK_COLOR = 10;
const LINK_CYAN = "#d9ffff";

/** The colours MetaTalk names by colorType rather than writing out, as they
 *  look on the talker. Not in any file: measured off screenshots of Bente's
 *  device (2026-12-02), which is why only the four seen there are here. 5 is
 *  the start key's blue, under its white house (OWN_HOME). A key of another
 *  colorType reads as plain and keeps its colorType, because an untouched
 *  colour is never written (keyFor()). */
const COLOR_TYPES: Readonly<Record<number, string>> = {
  [LINK_COLOR]: LINK_CYAN, 3: "#e0fefe", 4: "#deeafe", 5: "#5ba2d3",
};

/** The start key's picture: MetaTalk's own house, which the talker draws and
 *  METACOM does not have. A key keeps the name, so the talker keeps its house;
 *  the editor draws METACOM's in its place (data/symbols.ts) in the talker's
 *  two tones (shell/homekey.ts). */
export const OWN_HOME = "metacom:m_home";

/** The colours the sheet offers a key, by the name it shows them under: the
 *  ones a MetaTalk vocabulary uses, again measured off the talker. Link is
 *  first because it is the one MetaTalk itself hands out. */
export const KEY_COLORS = [
  { key: "link", hex: LINK_CYAN },
  { key: "blue", hex: "#d9e9fd" },
  { key: "yellow", hex: "#fdfdc5" },
  { key: "pink", hex: "#fdd5e1" },
  { key: "red", hex: "#e83020" },
] as const;

/** A key's background as "#rrggbb", or "" for the plain key. Its own colour
 *  ("RRGGBBAA", alpha ignored - MetaTalk writes FF) wins over its colorType,
 *  as it does on the talker. */
export function keyColorOf(key: MetaTalkRecord): string {
  const own = /^([0-9a-f]{6})[0-9a-f]{2}$/i.exec(text(key.customColorString));
  if (own) return `#${own[1]!.toLowerCase()}`;
  return COLOR_TYPES[rawValue(key.colorType)] ?? "";
}

/** A colour written onto a key: by its colorType where MetaTalk has one for
 *  it, and spelled out otherwise - the link cyan always, see LINK_COLOR. */
function writeColor(key: MetaTalkRecord, color: string): void {
  const type = Object.entries(COLOR_TYPES)
    .find(([type, hex]) => hex === color && Number(type) !== LINK_COLOR)?.[0];
  delete key.customColorString;
  key.colorType = { rawValue: type ? Number(type) : 0 };
  if (color && !type) key.customColorString = `${color.slice(1).toUpperCase()}FF`;
}

/** A key as the talker has to read it to show what the editor shows, whether
 *  or not anybody edited it.
 *
 *  colorType 10 becomes the cyan spelled out; a colour of its own already wins
 *  over its colorType on the talker, and stays.
 *
 *  And every picName leaves in lower case, the one the key was read with too,
 *  but MetaTalk's own M_empty (MIXED_CASE). A key carrying a record from an
 *  earlier export of this editor reads as unchanged, so nothing else would
 *  write its name again - and Bente's Sammlung held 187 such records with a
 *  capital, from before writePicture() folded names (2026-12-03). The talker
 *  cannot have written one: MetaTalk's own vocabularies hold no other name
 *  with a capital. */
function forTalker(key: MetaTalkRecord): MetaTalkRecord {
  let out = key;
  if (rawValue(key.colorType) === LINK_COLOR) {
    out = { ...out, colorType: { rawValue: 0 },
            customColorString: text(key.customColorString) || `${LINK_CYAN.slice(1).toUpperCase()}FF` };
  }
  const picName = text(key.picName);
  if (!MIXED_CASE.has(picName) && talkerPicName(picName) !== picName) {
    out = { ...out, picName: talkerPicName(picName) };
  }
  return out;
}

/** The colour of an empty cell of a page read from MetaTalk, or "". An empty
 *  key is not a button, but it can be coloured - a blue row waiting for the
 *  afternoon's plan - and the board shows it, and a button put there starts
 *  out wearing it. */
export function emptyColorAt(page: AppPage | undefined, firstColumn: MetaTalkPage | undefined,
                             grid: GridSize, row: number, col: number): string {
  const source = col === 0 ? firstColumn : page?.metatalk;
  const index = col === 0 ? row : row * (grid.columns - 1) + col - 1;
  const key = source?.rest.find((one) => one.index === index)?.key;
  return key ? keyColorOf(key) : "";
}

/** MetaTalk's word types as the editor's word classes - boot_data.ts's
 *  WORD_CLASSES. The classes are for drawing only: a key's word type is the
 *  lexicon's and is never written from here (see keyFor()). */
const CLASS_OF_TYPE: Record<string, string> = {
  N: "noun", V: "verb", ADJ: "descriptor", PRON: "pronoun",
  ART: "misc", EXTRA_LW: "misc", CONJ: "misc", PHR: "social",
};

/** The things a button knows, as a key reads into them. */
type Fields = Pick<AppButton, "label" | "vocalization" | "symbol" | "wordClass" | "act" | "keyColor">;

/** A key's own picture, under the name it is stored as in this browser. */
const pictureName = (keyId: string): string => `KP_${keyId}.png`;
const recordingName = (keyId: string): string => `KA_${keyId}.caf`;

/** A METACOM name as the talker spells it: in lower case, all of it.
 *
 *  MetaTalk names every picture in lower case - its own vocabularies hold no
 *  picName with a capital but its special M_empty - and the talker draws a
 *  "?" for a name with one. Bente's whole Sammlung, exported with the folder's
 *  spelling, showed a "?" on every key whose METACOM file has a capital
 *  (heizungSW, Sofa, STOPProt) and on none of the others (2026-12-03). Safe
 *  to fold: no two of METACOM 9's 17,114 names differ only by case. */
export const talkerPicName = (name: string): string => name.toLowerCase();

/* The names MetaTalk itself writes with a capital, kept as they are. */
const MIXED_CASE: ReadonlySet<string> = new Set(["M_empty"]);

/** The folder's own spelling of a talker's picName, or null where the folder
 *  has no picture of that name in any case - or is not read yet. */
export type LibraryName = (picName: string) => string | null;

/** What a key reads as. `pageIds` resolves a target name to a page id.
 *
 *  A key leading to a page that is not in this vocabulary - MetaTalk's own
 *  pages, or one that was deleted - reads as a plain key: there is nothing the
 *  editor could point it at. Its record still holds the target, and writing an
 *  untouched key back writes it unchanged. */
function fieldsOf(key: MetaTalkRecord, pageIds: ReadonlyMap<string, string>,
                  library: LibraryName = () => null): Fields {
  const own = key.hasCustomText === true;
  const label = own ? shown(key.customDisplayText) || shown(key.displayText) : shown(key.displayText);
  const said = own ? text(key.customSpeechText) : "";

  const picName = shown(key.picName);
  // The talker's "heizungsw" is the folder's "heizungSW"; a name the folder
  // does not have in any case stays as the talker wrote it.
  const symbol = key.hasCustomImage === true ? pictureName(text(key.id))
    : picName ? `metacom:${library(picName) ?? picName}` : "";

  const page = pageIds.get(text(key.target));
  const action = rawValue(key.actionType);
  const act: Act = page && action === ACTION.go ? { kind: "goto", page }
    : page && action === ACTION.speakAndGo ? { kind: "goto", page, alsoAppend: true }
      : { kind: "append" };

  const keyColor = keyColorOf(key);
  return {
    label,
    vocalization: said && said !== label ? said : "",
    symbol,
    wordClass: CLASS_OF_TYPE[text(key.wordType)] ?? "",
    act,
    ...(keyColor ? { keyColor } : {}),
  };
}

const isEmptyKey = (key: MetaTalkRecord): boolean => rawValue(key.actionType) === ACTION.empty;

// --- Reading -------------------------------------------------------------------

/** What a vocabulary read as: the Sammlung, what it was called, and the
 *  pictures of its own that it brought, for the shell to store. */
export interface ReadVocabulary {
  layout: AppLayout;
  name: string;
  pictures: { name: string; bytes: Bytes }[];
}

/** The page a cell of the grid is, counting the favourites column as 0. */
const cellOf = (index: number, columns: number) => ({
  row: Math.floor(index / (columns - 1)),
  col: (index % (columns - 1)) + 1,
});

export function readVocabulary(members: Members, library?: LibraryName): ReadVocabulary {
  const packageInfo = json(members, PACKAGE_INFO);
  const vocabInfo = record(packageInfo.vocabInfo);
  const grid = gridOf(text(vocabInfo.format));
  const folder = `Package/Vocab_${text(vocabInfo.id)}/`;
  const vocab = json(members, `${folder}Vocab.json`);
  const infos = (Array.isArray(vocab.pageInfoArray) ? vocab.pageInfoArray : []).map(record);
  const pageIds = new Map(infos.map((info) => [text(info.name), text(info.id)]));

  const pictures: ReadVocabulary["pictures"] = [];
  const recordings: Record<string, string> = {};
  const perPage = grid.rows * (grid.columns - 1);

  /** One page's keys as buttons, and what no button stands for. */
  function readPage(info: MetaTalkRecord, place: (index: number) => { row: number; col: number } | null) {
    const dir = `${folder}Page_${text(info.id)}/`;
    const page = json(members, `${dir}Page.json`);
    const { keyArray, ...fields } = page;
    const keys = (Array.isArray(keyArray) ? keyArray : []).map(record);

    const buttons: AppButton[] = [];
    const rest: MetaTalkPage["rest"] = [];
    keys.forEach((key, index) => {
      const at = place(index);
      if (!at || isEmptyKey(key)) {
        rest.push({ index, key });
        return;
      }
      const id = text(key.id) || crypto.randomUUID().toUpperCase();
      buttons.push({ id, ...at, ...fieldsOf(key, pageIds, library), metatalk: key });
      const picture = members.get(`${dir}${pictureName(id)}`);
      if (key.hasCustomImage === true && picture) pictures.push({ name: pictureName(id), bytes: picture });
      const recording = members.get(`${dir}${recordingName(id)}`);
      if (recording) recordings[recordingName(id)] = toBase64(recording);
    });
    return { buttons, source: { info, fields, rest, length: keys.length } satisfies MetaTalkPage };
  }

  const favoritesInfo = infos.find((info) => text(info.name) === FAVORITES);
  if (!favoritesInfo) throw new MetaTalkRefused("damaged", `no ${FAVORITES} page`);
  const favorites = readPage(favoritesInfo,
    (index) => (index < grid.rows ? { row: index, col: 0 } : null));

  const pages: AppPage[] = infos
    .filter((info) => info !== favoritesInfo)
    .map((info) => {
      const { buttons, source } = readPage(info,
        (index) => (index < perPage ? cellOf(index, grid.columns) : null));
      return { id: text(info.id), name: text(info.name), buttons, metatalk: source };
    });
  if (!pages.length) throw new MetaTalkRefused("damaged", "no pages");

  const vocabRest = { ...vocab };
  delete vocabRest.pageInfoArray;
  const layout: AppLayout = {
    target: "metatalk",
    ...(text(vocabInfo.lang) ? { language: text(vocabInfo.lang) } : {}),
    // Every picName is a METACOM file name: MetaTalk draws from METACOM.
    symbolSource: "metacom",
    grid,
    pages,
    firstColumn: favorites.buttons,
    firstColumnGap: true,
    // MetaTalk shows word types as a corner, and by default not at all; a
    // fill would paint the board in colours the talker never shows.
    wordColor: "off",
    home: pages.find((page) => page.name === MAIN)?.id ?? pages[0]!.id,
    metatalk: { packageInfo, vocab: vocabRest, favorites: favorites.source, recordings },
  };
  return { layout, name: text(vocabInfo.name), pictures };
}

// --- Writing -------------------------------------------------------------------

/** A reference as the bytes of the picture behind it, or null. */
export type PictureBytes = (reference: string) => Promise<Bytes | null>;

/** The members of the .mt40, and how many pictures could not go in with it -
 *  a reference this browser cannot resolve, or a picture that is not a PNG,
 *  which is the only kind MetaTalk takes. Making one a PNG of KEY_PICTURE's
 *  size is the caller's `PictureBytes`, which has a browser to draw with; see
 *  exportVocabulary(). */
export interface WrittenVocabulary {
  members: ZipMember[];
  missing: number;
}

/** The size of a key's own picture. MetaTalk draws one at its pixel size
 *  rather than fitted to the key, so an uploaded photo at full resolution
 *  spilled over the whole page on Bente's talker (2026-12-03). Every one of
 *  the 157 pictures in MetaTalk's own Silben.4x7 is this size. Drawing one to
 *  it needs a canvas, which is the caller's - see exportVocabulary(). */
export const KEY_PICTURE = { width: 133, height: 111 } as const;

const PNG = [0x89, 0x50, 0x4e, 0x47];
const isPng = (bytes: Bytes): boolean => PNG.every((byte, at) => bytes[at] === byte);

/** A key nobody has written before, in the shape MetaTalk gives a key with
 *  text of its own. Its fields are set by keyFor(). */
const blankKey = (): MetaTalkRecord => ({
  wordType: "NONE", wordForm: "BASE", lang: { rawValue: 0 }, hasCustomText: true,
  target: NONE, speechText: NONE, customDisplayWordType: "NONE", customWordForm: "BASE",
  lex: "", term: "", colorType: { rawValue: 0 }, isAudioOn: false,
  termWithForm: "FUNC::M_EMPTY", displayWordType: "NONE", hasCustomImage: false,
  isKeyOn: true,
});

/** The empty key MetaTalk fills an unused cell with. */
const emptyKey = (): MetaTalkRecord => ({
  ...blankKey(), wordType: "FUNC", hasCustomText: false, displayText: NONE,
  picName: NONE, actionType: { rawValue: ACTION.empty }, termWithForm: NONE,
  id: crypto.randomUUID().toUpperCase(),
});

const sameAct = (a: Act, b: Act): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Everything a key needs to know about the vocabulary around it. */
interface Writing {
  /** Page id to the name a link writes. */
  names: ReadonlyMap<string, string>;
  /** Page name to id as it was when the vocabulary was read, to tell what a
   *  key's record meant then from what its button says now. */
  readIds: ReadonlyMap<string, string>;
  mainName: string;
  recordings: Record<string, string>;
  pictureBytes: PictureBytes;
  /** Key ids already written: a copied button carries its original's record. */
  used: Set<string>;
  missing: number;
}

/** The text a key says and shows, written over what it had. A lexicon key
 *  stops being one here: its term would say the old word. A key with its own
 *  text already keeps its word type, and its recording while it says the same. */
function writeText(key: MetaTalkRecord, button: AppButton, was: Fields | undefined): void {
  const spoken = button.vocalization || button.label;
  const own = key.hasCustomText === true;
  Object.assign(key, {
    hasCustomText: true,
    displayText: button.label || NONE,
    customDisplayText: button.label,
    // An empty speech text says what the key shows, and still does.
    customSpeechText: own && !text(key.customSpeechText) && !button.vocalization ? "" : spoken,
    customWordAndSpeechForms: [[spoken]],
  });
  if (!own) {
    // The lexicon entry no longer says what the key shows, so it goes, and
    // the word type that named it with it.
    Object.assign(key, {
      wordType: "NONE", displayWordType: "NONE", customDisplayWordType: "NONE",
      term: "", termWithForm: "FUNC::M_EMPTY",
    });
  }
  // A recording says the words the key said, and once they change, the wrong ones.
  if (!was || (was.vocalization || was.label) !== spoken) key.isAudioOn = false;
}

/** What a press does, as actionType and target. The bar's own controls have
 *  no MetaTalk key to become and are written as keys that speak. */
function writeAct(key: MetaTalkRecord, act: Act, at: Writing, isNew: boolean): void {
  const go = (page: string, speak: boolean) => {
    key.actionType = { rawValue: speak ? ACTION.speakAndGo : ACTION.go };
    key.target = at.names.get(page) ?? NONE;
    // Only where the button has no colour of its own; keyFor() writes that.
    if (isNew) writeColor(key, LINK_CYAN);
  };
  switch (act.kind) {
    case "goto": go(act.page, act.alsoAppend === true); break;
    case "home":
      key.actionType = { rawValue: act.alsoAppend ? ACTION.speakAndGo : ACTION.go };
      key.target = at.mainName;
      break;
    default:
      key.actionType = { rawValue: ACTION.speak };
      key.target = NONE;
  }
}

/** A picture the key carries in the file rather than by name, as a member
 *  beside its page. False when there are no bytes for it, or none MetaTalk
 *  takes. */
async function carryPicture(symbol: string, at: Writing, media: ZipMember[],
                            dir: string, id: string): Promise<boolean> {
  const bytes = await at.pictureBytes(symbol);
  if (!bytes || !isPng(bytes)) {
    at.missing++;
    return false;
  }
  media.push({ name: `${dir}${pictureName(id)}`, data: bytes, deflate: false });
  return true;
}

/** The picture a button chose, written over whatever the key had. */
async function writePicture(key: MetaTalkRecord, symbol: string, at: Writing,
                            media: ZipMember[], dir: string, id: string): Promise<void> {
  // MetaTalk names a picture by its file name alone. A pick here also says
  // which folder it came from - "Symbole_PNG/PNG_ohne_Rahmen/Haus/haus4SW" -
  // and the device has its own pictures, so the folders mean nothing there.
  const named = symbol.startsWith("metacom:") ? symbol.slice("metacom:".length).split("/").pop() ?? "" : "";
  key.picName = named ? talkerPicName(named) : NONE;
  key.hasCustomImage = !named && !!symbol && await carryPicture(symbol, at, media, dir, id);
}

/** One button as a MetaTalk key: its record with the edits written over it.
 *
 *  Two things a button can say are not written. Its word class is drawn from
 *  the key's word type and never the other way round: a word type names an
 *  entry in MetaTalk's lexicon, and a class chosen here has no entry to name.
 *  And a crossed-out picture has no field in a MetaTalk key. */
async function keyFor(button: AppButton, at: Writing, dir: string,
                      media: ZipMember[]): Promise<MetaTalkRecord> {
  const read = button.metatalk;
  const was = read ? fieldsOf(read, at.readIds) : undefined;
  const key: MetaTalkRecord = read ? { ...read } : blankKey();

  let id = button.id.toUpperCase();
  if (at.used.has(id)) id = crypto.randomUUID().toUpperCase();
  at.used.add(id);
  const readId = text(read?.id);
  key.id = id;

  if (!was || was.label !== button.label || was.vocalization !== button.vocalization) {
    writeText(key, button, was);
  }
  // A link is written again whenever the page it names has a new name, which
  // the record's target cannot know about.
  const target = button.act.kind === "goto" ? at.names.get(button.act.page) : undefined;
  if (!was || !sameAct(was.act, button.act) || (target !== undefined && target !== key.target)) {
    writeAct(key, button.act, at, !read);
  }
  // A new key with no colour keeps what writeAct() gave it, which for a link
  // is the link cyan.
  if (was ? (was.keyColor ?? "") !== (button.keyColor ?? "") : button.keyColor) {
    writeColor(key, button.keyColor ?? "");
  }
  if (!was || was.symbol !== button.symbol) {
    await writePicture(key, button.symbol, at, media, dir, id);
  } else if (key.hasCustomImage === true) {
    // Unchanged, but the file goes with the key, under the key's id.
    key.hasCustomImage = await carryPicture(button.symbol, at, media, dir, id);
  }
  if (key.isAudioOn === true) {
    // A key whose recording is not in the file would play silence.
    const recording = at.recordings[recordingName(readId)];
    // Deflated: a .caf is mostly plain samples, and comes to a third of itself.
    if (recording) media.push({ name: `${dir}${recordingName(id)}`, data: fromBase64(recording) });
    else key.isAudioOn = false;
  }
  return key;
}

/** A page's keyArray: the buttons in their cells, and what no button stands
 *  for back where it was read.
 *
 *  As long as it was, or as long as the grid for a page made here - and
 *  longer only where a button now sits past the end of a short page. */
async function keyArray(buttons: readonly AppButton[], source: MetaTalkPage | undefined,
                        cells: number, index: (button: AppButton) => number,
                        at: Writing, dir: string, media: ZipMember[]): Promise<MetaTalkRecord[]> {
  const placed = buttons.map((button) => [index(button), button] as const)
    .filter(([place]) => place >= 0 && place < cells);
  const size = Math.max(source?.length ?? cells, ...placed.map(([place]) => place + 1));
  const keys: (MetaTalkRecord | undefined)[] = new Array(size).fill(undefined);
  for (const { index: place, key } of source?.rest ?? []) keys[place] = key;
  for (const [place, button] of placed) keys[place] = await keyFor(button, at, dir, media);
  return Array.from(keys, (key) => (key ? forTalker(key) : emptyKey()));
}

/** MetaTalk links by name, so every page needs one and no two may share it. */
function pageNames(pages: readonly AppPage[]): Map<string, string> {
  const taken = new Set([FAVORITES]);
  const names = new Map<string, string>();
  pages.forEach((page, at) => {
    const wanted = page.name.trim() || `Seite ${at + 1}`;
    let name = wanted;
    for (let n = 2; taken.has(name); n++) name = `${wanted} ${n}`;
    taken.add(name);
    names.set(page.id, name);
  });
  return names;
}

/** The Sammlung as the members of an .mt40, named `name` on the talker. */
export async function writeVocabulary(layout: AppLayout, name: string,
                                      pictureBytes: PictureBytes): Promise<WrittenVocabulary> {
  const source = layout.metatalk;
  if (!source) throw new MetaTalkRefused("not-from-metatalk", "this Sammlung was not read from MetaTalk");
  const vocabInfo = record(source.packageInfo.vocabInfo);
  const grid = gridOf(text(vocabInfo.format));
  if (grid.rows !== layout.grid.rows || grid.columns !== layout.grid.columns) {
    throw new MetaTalkRefused("grid",
      `the vocabulary is ${grid.rows}x${grid.columns}, the Sammlung ${layout.grid.rows}x${layout.grid.columns}`);
  }

  const names = pageNames(layout.pages);
  const readIds = new Map(layout.pages.flatMap((page) =>
    page.metatalk ? [[text(page.metatalk.info.name), page.id] as const] : []));
  const at: Writing = {
    names, readIds,
    mainName: names.get(layout.home) ?? MAIN,
    recordings: source.recordings,
    pictureBytes,
    used: new Set(),
    missing: 0,
  };

  const folder = `Package/Vocab_${text(vocabInfo.id)}/`;
  const perPage = grid.rows * (grid.columns - 1);
  const pageMembers: ZipMember[] = [];
  const media: ZipMember[] = [];

  async function writePage(info: MetaTalkRecord, fields: MetaTalkRecord, keys: () => Promise<MetaTalkRecord[]>) {
    pageMembers.push(jsonMember(`${folder}Page_${text(info.id)}/Page.json`,
                                { ...fields, keyArray: await keys() }));
    return info;
  }

  const favoritesDir = `${folder}Page_${text(source.favorites.info.id)}/`;
  const infos = [await writePage(source.favorites.info, source.favorites.fields, () =>
    keyArray(layout.firstColumn ?? [], source.favorites, grid.rows,
             (button) => button.row, at, favoritesDir, media))];

  for (const one of layout.pages) {
    const id = one.id.toUpperCase();
    const info = {
      ...(one.metatalk?.info ?? {
        pageType: "page", lang: text(vocabInfo.lang) || "de", template: "keyGrid", version: "4.0",
      }),
      id, name: names.get(one.id)!,
    };
    infos.push(await writePage(info, one.metatalk?.fields ?? {}, () =>
      // Column one is MetaTalk's favourites, never a page's own: a page button
      // standing there has no cell on this page, and the index below would
      // otherwise land it on the last key of the row above.
      keyArray(one.buttons, one.metatalk, perPage,
               (button) => button.col < 1 ? -1 : button.row * (grid.columns - 1) + button.col - 1,
               at, `${folder}Page_${id}/`, media)));
  }

  const packageInfo = { ...source.packageInfo, vocabInfo: { ...vocabInfo, name } };
  return {
    members: [
      jsonMember(PACKAGE_INFO, packageInfo),
      jsonMember(`${folder}Vocab.json`, { ...source.vocab, pageInfoArray: infos }),
      ...pageMembers,
      ...media,
    ],
    missing: at.missing,
  };
}

/** Some of the Sammlung's Seiten as a MetaTalk page package: what MetaTalk
 *  adds to the Seiten-Manager of the vocabulary open on the iPad, without
 *  replacing the vocabulary (docs/glossary.md, "Seitenpaket").
 *
 *  The shape is the one Cidar's own page packages have (metacom-symbole.de,
 *  "Seiten_chenlein_6x11.mt40"): packageInfo with `packageType: "page"` and a
 *  `pageInfos` list, then `Package/Page_<id>/Page.json` per page, and no
 *  Vocab folder. Those carry no photos of their own, so where a key's own
 *  picture goes is this writer's guess - beside its Page.json, the way a
 *  vocabulary keeps it. The first import on the iPad is the test of that.
 *
 *  Names are the ones the whole vocabulary would get, so a link from one of
 *  these pages finds the page of that name on the iPad. MetaTalk refuses a
 *  page whose name is already there, which is why the iPad's copy is deleted
 *  first. */
export async function writePagePackage(layout: AppLayout, pageIds: readonly string[],
                                       pictureBytes: PictureBytes): Promise<WrittenVocabulary> {
  const source = layout.metatalk;
  if (!source) throw new MetaTalkRefused("not-from-metatalk", "this Sammlung was not read from MetaTalk");
  const vocabInfo = record(source.packageInfo.vocabInfo);
  const grid = gridOf(text(vocabInfo.format));
  if (grid.rows !== layout.grid.rows || grid.columns !== layout.grid.columns) {
    throw new MetaTalkRefused("grid",
      `the vocabulary is ${grid.rows}x${grid.columns}, the Sammlung ${layout.grid.rows}x${layout.grid.columns}`);
  }
  const chosen = layout.pages.filter((page) => pageIds.includes(page.id));
  if (!chosen.length) throw new MetaTalkRefused("no-pages", "no page was chosen");

  const names = pageNames(layout.pages);
  const readIds = new Map(layout.pages.flatMap((page) =>
    page.metatalk ? [[text(page.metatalk.info.name), page.id] as const] : []));
  const at: Writing = {
    names, readIds,
    mainName: names.get(layout.home) ?? MAIN,
    recordings: source.recordings,
    pictureBytes,
    used: new Set(),
    missing: 0,
  };
  const perPage = grid.rows * (grid.columns - 1);
  const pageMembers: ZipMember[] = [];
  const media: ZipMember[] = [];
  const infos: MetaTalkRecord[] = [];
  for (const one of chosen) {
    const id = one.id.toUpperCase();
    const dir = `Package/Page_${id}/`;
    const info = {
      pageType: "page", lang: text(vocabInfo.lang) || "de", template: "keyGrid", version: "4.0",
      ...(one.metatalk?.info ?? {}),
      id, name: names.get(one.id)!,
    };
    const keys = await keyArray(one.buttons, one.metatalk, perPage,
      (button) => button.col < 1 ? -1 : button.row * (grid.columns - 1) + button.col - 1,
      at, dir, media);
    pageMembers.push(jsonMember(`${dir}Page.json`, { ...(one.metatalk?.fields ?? {}), keyArray: keys }));
    infos.push(info);
  }
  return {
    members: [
      jsonMember(PACKAGE_INFO, { packageVersion: "4.0", packageType: "page", pageInfos: infos }),
      ...pageMembers,
      ...media,
    ],
    missing: at.missing,
  };
}

/** A page package's name: the page's own for one, the Sammlung's for more,
 *  with the grid in it the way MetaTalk's own downloads have it. */
export function pagePackageFileName(stem: string, layout: AppLayout, pageNamesChosen: readonly string[]): string {
  const format = `${layout.grid.rows}x${layout.grid.columns}`;
  const base = pageNamesChosen.length === 1
    ? pageNamesChosen[0]!.replace(/[^\p{L}\p{N}_-]+/gu, "_")
    : `${stem}-Seiten`;
  return `${base}.${format}.mt40`;
}

/** What the file is called: MetaTalk's own files carry the grid in the name
 *  ("Silben.4x7.mt40"), and so does this one. */
export function vocabularyFileName(stem: string, layout: AppLayout): string {
  const format = `${layout.grid.rows}x${layout.grid.columns}`;
  return stem.endsWith(`.${format}`) ? `${stem}.mt40` : `${stem}.${format}.mt40`;
}

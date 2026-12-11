// A vorlaut-App package, read back in as a Raster Sammlung.
//
// app_package.ts writes the package and this reads it. They are two files for
// the reason app_package.ts gives for not being obf.ts: each direction is easy
// to read when it is the only one in the file, and nothing here is shared
// with the writer except the small helpers both are built from.
//
// The package is an .obz of exchange/SPEC.md's profile, and the import door
// hands every other .obz to obf.ts, whose reader is the talker's and refuses a
// page of more than five keys. What tells the two apart is the manifest:
// §4.1 makes `ext_lautstark_package_id` required in this profile, and the
// talker's never writes it.
//
// ---------------------------------------------------------------------------
// What comes back, and what does not
//
//   one board          -> one page, under the board's name
//   one button         -> one button, in the cell it sits in
//   load_board         -> a `goto` to the page that board became
//   manifest.root      -> the Startseite
//   §7.4's actions     -> the bar acts, and `:home`
//   a word class drawn -> the word class, and the Sammlung's Farbe nach Wortart
//   column one, the same on every board -> the shared Erste Spalte
//   the manifest's voice, gap and timings -> the Sammlung's own
//
// What does not, because the package never held it:
//
// - **Which symbol a picture was.** §5 bakes every picture into a PNG, and a
//   negated one with its cross drawn in. So each comes back as a picture of
//   the family's own, named after its own bytes, and stops being one the
//   picker can swap for another symbol.
// - **Recordings.** They are made again at the next export, from the text.
// - **The package id.** An import is a copy and gets a fresh id
//   (conventions §1.10), so the next export reaches a tablet as a second
//   package rather than replacing the one it came from (§8).
//
// A package built from a DIY Sammlung reads the same way and becomes a Raster
// of its own small grid. The one thing it carries that a Raster has no place
// for is a key that speaks on the way to another page
// (`ext_lautstark_speak_on_navigate`), and that key comes back as one that
// only goes there.
import { cssColor } from "./app_package.js";
import { WORD_CLASSES } from "../core/boot_data.js";
import type { Act, AppButton, AppLayout, AppPage, WordColor } from "../core/types.js";

type Members = Map<string, Uint8Array<ArrayBuffer>>;
type Json = Record<string, unknown>;

const MANIFEST = "manifest.json";

const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const record = (value: unknown): Json => (isJson(value) ? value : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function parsed(members: Members, name: string): Json | null {
  const bytes = members.get(name);
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isJson(value) ? value : null;
  } catch {
    return null;
  }
}

/** Whether a zip is a vorlaut-App package rather than a talker's .obz. */
export function isAppPackage(members: Members): boolean {
  return text(parsed(members, MANIFEST)?.ext_lautstark_package_id) !== "";
}

export interface ReadAppPackage {
  layout: AppLayout;
  /** The name the package was exported under. */
  name: string;
  /** The pictures it carried, under the names the buttons now use. */
  pictures: { name: string; bytes: Uint8Array<ArrayBuffer> }[];
}

/** One cell of a board, as far as reading it needs. */
interface Cell {
  button: Json;
  row: number;
  col: number;
}

export function readAppPackage(members: Members): ReadAppPackage {
  const manifest = parsed(members, MANIFEST);
  if (!manifest) throw new Error("This vorlaut-App file has no manifest.json.");
  const boardPaths = record(record(manifest.paths).boards);

  /* Every board, in the order the manifest names them. That order is the
   * order the pages had: app_package.ts numbers boards board-1, board-2, …
   * along the page strip. */
  const boards: { id: string; board: Json }[] = [];
  for (const [id, path] of Object.entries(boardPaths)) {
    const board = parsed(members, text(path));
    if (!board) throw new Error(`This vorlaut-App file is missing the page "${id}".`);
    boards.push({ id, board });
  }
  if (!boards.length) throw new Error("This vorlaut-App file has no pages in it.");

  const first = record(boards[0]!.board.grid);
  const grid = {
    rows: Math.max(1, Math.trunc(Number(first.rows) || 1)),
    columns: Math.max(1, Math.trunc(Number(first.columns) || 1)),
  };
  const pageOf = new Map(boards.map(({ id }) => [id, crypto.randomUUID()]));
  const rootPath = text(manifest.root);
  const rootId = boards.find(({ id }) => text(boardPaths[id]) === rootPath)?.id ?? boards[0]!.id;

  /* The word classes, by the colour each is drawn in. app_package.ts writes
   * cssColor(the class's hex), so that is the form to look up; the bare hex is
   * accepted as well, for a package written by hand. */
  const classOf = new Map<string, string>();
  for (const one of WORD_CLASSES) {
    classOf.set(cssColor(one.color).toLowerCase(), one.key);
    classOf.set(one.color.toLowerCase(), one.key);
  }
  let filled = false;
  let bordered = false;

  const pictures = new Map<string, Uint8Array<ArrayBuffer>>();

  /** A board's buttons, each with the cell grid.order puts it in. */
  function cellsOf(board: Json): Cell[] {
    const byId = new Map(list(board.buttons).map(record).map((one) => [text(one.id), one]));
    const cells: Cell[] = [];
    list(record(board.grid).order).forEach((row, r) => {
      list(row).forEach((id, c) => {
        const button = typeof id === "string" ? byId.get(id) : undefined;
        if (button && r < grid.rows && c < grid.columns) cells.push({ button, row: r, col: c });
      });
    });
    return cells;
  }

  /** A picture's name for the store: its own file name in the package, which
   *  app_package.ts makes from a digest of its bytes - so the same picture in
   *  two imports is one picture here. */
  function pictureOf(board: Json, imageId: string): string {
    if (!imageId) return "";
    const image = list(board.images).map(record).find((one) => text(one.id) === imageId);
    const path = text(image?.path) || text(record(record(manifest!.paths).images)[imageId]);
    const bytes = path ? members.get(path) : undefined;
    if (!bytes) return "";
    const name = path.slice(path.lastIndexOf("/") + 1);
    pictures.set(name, bytes);
    return name;
  }

  function actOf(button: Json): Act {
    const alsoAppend = button.ext_lautstark_append_on_navigate === true;
    const target = text(record(button.load_board).id);
    if (target && pageOf.has(target)) {
      return { kind: "goto", page: pageOf.get(target)!, ...(alsoAppend ? { alsoAppend } : {}) };
    }
    switch (text(button.action)) {
      case ":clear": return { kind: "clear" };
      case ":backspace": return { kind: "backspace" };
      case ":speak": return { kind: "sayBar" };
      case ":home": return { kind: "home", ...(alsoAppend ? { alsoAppend } : {}) };
    }
    return button.ext_lautstark_speak_immediately === true ? { kind: "speak" } : { kind: "append" };
  }

  function buttonOf(board: Json, { button, row, col }: Cell): AppButton {
    const label = text(button.label);
    const spoken = text(button.vocalization);
    const background = text(button.background_color).toLowerCase();
    const border = text(button.border_color).toLowerCase();
    let wordClass = "";
    if (classOf.has(border)) {
      wordClass = classOf.get(border)!;
      bordered = true;
    } else if (classOf.has(background)) {
      wordClass = classOf.get(background)!;
      filled = true;
    }
    return {
      id: crypto.randomUUID(),
      row,
      col,
      label,
      // The writer always writes what is spoken, the label included when the
      // two are the same; the editor keeps it only where it differs.
      vocalization: spoken && spoken !== label ? spoken : "",
      symbol: pictureOf(board, text(button.image_id)),
      wordClass,
      act: actOf(button),
    };
  }

  /* The Erste Spalte. The package has no field for it - §4.1 has the builder
   * repeat those buttons on every board - so it is shared when column one is
   * the same on every board, and each page's own otherwise. Compared as
   * written rather than as read, because reading mints fresh ids. */
  const columnOne = (board: Json): string => JSON.stringify(
    cellsOf(board).filter((cell) => cell.col === 0).map(({ button, row }) => {
      const { id: _id, load_board, image_id, ...rest } = button;
      const picture = list(board.images).map(record)
        .find((one) => text(one.id) === text(image_id));
      return { row, ...rest, to: text(record(load_board).id), picture: text(picture?.path) };
    }));
  const shared = boards.every(({ board }) => columnOne(board) === columnOne(boards[0]!.board));

  const pages: AppPage[] = boards.map(({ id, board }) => ({
    id: pageOf.get(id)!,
    name: text(board.name),
    buttons: cellsOf(board)
      .filter((cell) => !(shared && cell.col === 0))
      .map((cell) => buttonOf(board, cell)),
  }));
  const firstColumn = shared
    ? cellsOf(boards[0]!.board).filter((cell) => cell.col === 0)
      .map((cell) => buttonOf(boards[0]!.board, cell))
    : undefined;

  const wordColor: WordColor = bordered ? "border" : filled ? "fill" : "off";
  const locale = text(boards[0]!.board.locale);
  const language = locale.split(/[-_]/)[0]?.toLowerCase() ?? "";
  const voice = text(manifest.ext_lautstark_tts_voice);
  const source = text(manifest.ext_lautstark_symbol_source);
  const hold = Number(manifest.ext_lautstark_hold_time_ms) || 0;
  const release = Number(manifest.ext_lautstark_release_time_ms) || 0;

  const layout: AppLayout = {
    target: "app",
    ...(language ? { language } : {}),
    // The writer drops the "piper:" or "azure:" in front, because a tablet
    // cannot act on where a voice is synthesised. Azure's voices all end in
    // "Neural" and Piper's never do, so the prefix can be told from the name.
    ...(voice ? { voice: `${/Neural$/.test(voice) ? "azure" : "piper"}:${voice}` } : {}),
    ...(source === "arasaac" || source === "metacom" ? { symbolSource: source } : {}),
    grid,
    pages,
    ...(firstColumn ? { firstColumn } : {}),
    ...(manifest.ext_lautstark_first_column_gap === true ? { firstColumnGap: true } : {}),
    wordColor,
    ...(hold ? { holdTimeMs: hold } : {}),
    ...(release ? { releaseTimeMs: release } : {}),
    home: pageOf.get(rootId)!,
  };
  return {
    layout,
    name: text(manifest.ext_lautstark_package_name),
    pictures: [...pictures].map(([name, bytes]) => ({ name, bytes })),
  };
}

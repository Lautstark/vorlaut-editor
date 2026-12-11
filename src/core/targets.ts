// What each Ziel offers, in one table (adr/0028).
//
// The shell and both editors ask this rather than asking whether a Sammlung
// came from MetaTalk. Before it, that question was asked in twenty places and
// forgotten in the rest, which is how a MetaTalk Sammlung came to offer a
// press timing, a word colour and a crossed-out picture that its export never
// writes, and a Raster change its export then refused.
//
// A row says what the Ziel's own file can carry. Anything a row turns off is
// hidden, not disabled: there is nothing to explain about a control that does
// nothing for this device.
import { shapeOf, type Layout, type Shape, type Target } from "./types.js";

export interface TargetFacts {
  shape: Shape;
  /** The Raster's size and its shared first column can be changed. Off where
   *  the vocabulary owns them: MetaTalk's grid is its file's, and its first
   *  column is its favourites page. */
  rasterChanges: boolean;
  /** Farbe nach Wortart, the gap under the first column, and the Wortart on a
   *  Taste: read by the vorlaut-App's package, never written to an .mt40. */
  wordClasses: boolean;
  /** Bedienung: read by the vorlaut-App alone. */
  press: boolean;
  /** Durchgestrichen. MetaTalk has its own negation and the .mt40 writer does
   *  not draw one in. */
  negation: boolean;
  /** A Taste's own Farbe. MetaTalk's, and only MetaTalk's. */
  keyColor: boolean;
  /** The device speaks with the Sammlung's Stimme. Where it does not, the
   *  Stimme is only the one the editor's ▶ uses. */
  speaksWithVoice: boolean;
  /** Zur Startseite machen. MetaTalk opens on its own page, and nothing in an
   *  .mt40 says which one the editor would have chosen. */
  choosesHome: boolean;
  /** Single Seiten can leave on their own, as a page package the device adds
   *  to what it already has. MetaTalk's Seitenpaket alone. */
  exportsPages: boolean;
}

export const TARGETS: Readonly<Record<Target, TargetFacts>> = {
  diy: {
    shape: "five", rasterChanges: false, wordClasses: false, press: false,
    negation: true, keyColor: false, speaksWithVoice: true, choosesHome: false,
    exportsPages: false },
  app: {
    shape: "grid", rasterChanges: true, wordClasses: true, press: true,
    negation: true, keyColor: false, speaksWithVoice: true, choosesHome: true,
    exportsPages: false },
  metatalk: {
    shape: "grid", rasterChanges: false, wordClasses: false, press: false,
    negation: false, keyColor: true, speaksWithVoice: false, choosesHome: false,
    exportsPages: true },
};

/** A layout's Ziel. Absent is the DIY-Talker, for the reason DiyLayout.target
 *  gives: every layout written before there was a second editor is one. */
export const targetOf = (layout: Layout): Target => layout.target ?? "diy";

/** What this layout's Ziel offers. */
export const offers = (layout: Layout): TargetFacts => TARGETS[targetOf(layout)];

// The table and shapeOf() must agree, and a test holds them to it; this is the
// line a reader looking for the Form of a Ziel lands on.
export { shapeOf };

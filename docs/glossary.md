# Glossary

One word per thing, and one thing per word. The German column is what the
interface says; the code column is what the source says. Where they differ,
the difference is listed here once and nowhere else.

This file is the editor's own layer. The words the whole family shares —
**Sammlung**, **Sicherung**, **Exportieren**, **Herunterladen**,
**Symbolquelle**, **Einstellungen** — are settled in
[design.md §3](https://github.com/Lautstark/design/blob/main/docs/design.md#3-concept-and-vocabulary-glossary)
and are only repeated here where the editor narrows them.

## Where a Sammlung goes

| German | Code | Means |
| --- | --- | --- |
| **Ziel** | `target` | The device a Sammlung is made for. Chosen once, when the Sammlung is made, and never changed ([ADR 0028](../adr/0028-metatalk-is-a-third-target.md)). The interface asks it as „Wofür ist diese Sammlung?“ and afterwards shows the Ziel's name, not the word *Ziel*. |
| **DIY-Talker** | `"diy"` | The five-key device with displays for keys. |
| **vorlaut-App** | `"app"` | The Android app on a tablet. In full: „Tablet mit der vorlaut-App“. |
| **MetaTalk** | `"metatalk"` | Cidar's app on an iPad. In full: „iPad mit MetaTalk“. |
| **Form** | `shape` | What the pages look like, which follows from the Ziel and is never chosen: **Raster** (`"grid"`: vorlaut-App, MetaTalk) or **Fünf Tasten** (`"five"`: DIY-Talker). Which editor opens is a question about the Form. |
| **Gerät** | — | The thing the Sammlung ends up on: the DIY-Talker, the tablet, the iPad. Never the computer the editor runs in; that is „dieser Browser“. |
| **Talker** | — | Any device a child speaks with, in a general sentence („ein Kind mit Talker“). Never the name of one of the three, because it fits all three: always „DIY-Talker“, „vorlaut-App“ or „MetaTalk“. |
| **vorlaut** | — | The editor, this program. Never one of the Ziele on its own: the app is always „vorlaut-App“. |

## What a Sammlung holds

| German | Code | Means |
| --- | --- | --- |
| **Sammlung** | `Layout` (data), `collection` (shell) | Everything made for one Ziel: pages, keys, settings. Not *Vokabular*, not *Board*. |
| **Seite** | `page`; `set` in the five-key editor | One screen of keys. `set` is the older name and goes when that code is next touched. |
| **Startseite** | `home` | The page the Gerät opens on. On the DIY-Talker it is the first page. MetaTalk chooses its own, so a MetaTalk Sammlung has none to set. |
| **Taste** | `button` (Raster), `key` (Fünf Tasten) | One place on a page that does something when pressed. The two code words stay, and no third one is added. |
| **Aufschrift** | `label` | What is written on the Taste. The DIY-Talker shows none. |
| **Gesprochen** | `vocalization` | What the Taste says, when that is not the Aufschrift. |
| **Bild** | `symbol` | The picture on a Taste: a **Symbol** from a Symbolquelle or a **Foto** of the family's own. |
| **Durchgestrichen** | `negated` | The Bild with a red cross over it. |
| **Wortart** | `wordClass` | Noun, verb, … . It colours the Taste when **Farbe nach Wortart** is on. |
| **Farbe** | `keyColor` | A Taste's own fill colour. MetaTalk only. |
| **Erste Spalte** | `firstColumn` | The column of Tasten that stays on every page. Raster only. |
| **Satzleiste** | `bar` | The strip at the top where pressed words build a sentence. Raster only. |
| **Bedienung** | `holdTimeMs`, `releaseTimeMs` | When a press counts: Sofort, Einmal pro Druck, Erst beim Halten. Read by the vorlaut-App only. |
| **Stimme** | `voice` | The voice the Gerät speaks with. For MetaTalk it is chosen on the iPad, and the editor's own is the **Stimme zum Probehören**. |
| **Symbolquelle** | `symbolSource` | ARASAAC or METACOM: where the Bild picker looks first. |

## What a Taste does

Today the word **Wort** means two different presses: on the DIY-Talker the
word is said, and in the vorlaut-App it goes into the Satzleiste. The names
below are **proposed, not yet decided**: they would change labels in both
editors. Until they are decided, the interface keeps today's words, which the
table gives as „was …“.

| German | Code | Means | DIY-Talker | vorlaut-App | MetaTalk |
| --- | --- | --- | --- | --- | --- |
| **Sprechen** | `speak` | Says itself; the page stays. | ✓ (was „Wort“) | ✓ (was „Ausruf“) | ✓ |
| **In den Satz** | `append` | Goes into the Satzleiste. | — | ✓ (was „Wort“) | same as Sprechen |
| **Weiter** | `goto`, `home` | Goes to another Seite and says nothing. | ✓ | ✓ (was „Zu einer Seite“) | ✓ |
| **Sprechen und weiter** | `goto` + `alsoSpeak` (Fünf Tasten), `goto` + `alsoAppend` (MetaTalk) | Says itself, then goes to another Seite. | ✓ (was „Wort & weiter“) | — | ✓ |
| **In den Satz und weiter** | `goto` + `alsoAppend` | Goes into the Satzleiste, then to another Seite. | — | ✓ (was „Wort und weiter“) | same as Sprechen und weiter |

MetaTalk has one kind of word key, so a MetaTalk Sammlung offers *Sprechen*
and *Sprechen und weiter* and not the Satz pair. The Satzleiste's own keys —
`clear`, `backspace`, `sayBar` — are kept when a file brings them and are not
offered: the vorlaut-App and MetaTalk draw those keys themselves.

## Moving things in and out

| German | Code | Means |
| --- | --- | --- |
| **Exportieren** | `export…` | A file of this Sammlung, or of some of its Seiten, leaves for a Ziel. For its own Ziel nothing is lost. For another one it is still *Exportieren* („für die vorlaut-App“), and the dialog says what is lost. |
| **Datei für …** | — | What an export produces, named for its Ziel: „Datei für den DIY-Talker“ (`.obz`), „Datei für die vorlaut-App“ (an `.obz` of the Lautstark Board Package profile, [exchange/SPEC.md](../exchange/SPEC.md), handed over as `.zip` because Chrome on Android refuses `.obz`), „Datei für MetaTalk“ (`.mt40`). All three can be imported again; from the vorlaut-App's, pictures come back as the family's own, because it holds them as pixels. |
| **Übertragen** | — | Getting that file onto the Gerät: the cable for the DIY-Talker, „An Tablet senden“ for the vorlaut-App, AirDrop for the iPad. |
| **Importieren** | `import…` | A file comes in and becomes a **new** Sammlung, always ([conventions §1.10](https://github.com/Lautstark/design/blob/main/docs/conventions.md)). |
| **Vokabular** | `vocab` | MetaTalk's word for a whole `.mt40`. It appears only in sentences about the iPad. |
| **Seitenpaket** | `pagePackage` | An `.mt40` holding only some Seiten, which MetaTalk adds into an existing Vokabular. |
| **Sicherung** | — | Everything, as one file or into a folder (family word). |
| **Einstellungen** | — | This browser's settings, at the foot of the sidebar. |
| **Einstellungen dieser Sammlung** | — | What one Sammlung is set to. |

## Words not to use

| Instead of | Say |
| --- | --- |
| Board, Layout, Vokabular (for a Sammlung) | Sammlung |
| Talker (for one particular device) | DIY-Talker, vorlaut-App, MetaTalk |
| Gerät (for the computer) | dieser Browser |
| Tablet (in a text that also reaches MetaTalk Sammlungen) | das Gerät, or the Ziel's name |
| Wort, Ausruf (for what a Taste does) | Sprechen, In den Satz — once the names above are decided |
| Paket (in the interface) | Datei für die vorlaut-App |
| Umwandeln | Exportieren für … |

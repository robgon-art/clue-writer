# ClueWriter

<img width="1218" height="545" alt="image" src="https://github.com/user-attachments/assets/6bc4f6c4-f546-41e7-af6b-1e7f0ec0ca9c" />


A crossword clue editor for Across Lite text files. Select an Across or Down
entry, explore historical clues ranked by frequency, click a suggestion to use it,
and edit the wording freely.

## Run

Requires Node.js 22.18 or newer, with built-in `node:sqlite` support.

```sh
npm install
npm run build
npm start
```

Open http://127.0.0.1:3001. For development, run `npm run dev` instead and open
http://127.0.0.1:5173. Both servers bind to the loopback interface by default.

To test the production server with the listen address used on a Node.js web host:

```sh
npm run build
HOST=0.0.0.0 PORT=3002 npm start
```

Open http://127.0.0.1:3002. This setting also accepts connections from your network.
On a web host, use `npm ci && npm run build` as the build command and `npm start`
as the start command. Set `HOST=0.0.0.0` and use the host's assigned `PORT`.

The first server startup streams the datasets into `.cache/clues.sqlite`. Subsequent
starts reuse the index unless a dataset's path, size, or modification time changes.
The terminal reports indexing results; the app footer also reports excluded empty
records. The SQLite experimental warning on Node 22 is expected.

Both processed datasets are included in the repository. The default dataset
directory, relative to this project, is:

```text
data/
  crossword-data.jsonl
  mini-data.jsonl
```

The datasets are based on
[timjkong/nyt-crossword-data](https://github.com/timjkong/nyt-crossword-data),
which documents collecting clues from NYT Daily and Mini crossword snapshots
through November 12, 2024.

Each UTF-8 JSONL record must have string `word` and `clue` fields. Empty answers and
whitespace-only clues are excluded and counted. Punctuation-only clues are retained.
Invalid JSON or field types stop
indexing with the filename and line number; a failed rebuild does not replace the
previous index contents.

Set `CLUE_DATA_DIR` to use another directory containing those two filenames.
`CLUE_SAMPLE_PATH` overrides the sample puzzle path, which defaults to
`examples/Creative Cloud Add-Ons v03.TXT`. `PORT` overrides the backend port (default 3001);
the development proxy expects the default port.

## Static hosting

```sh
npm run build:static
npm exec -- vite preview --mode static
```

Open the URL printed by Vite. The static build includes the sample puzzle and a
precomputed clue index. The browser loads a small part of the index for each
selected answer and looks up the suggestions locally.

Publish the contents of `dist-static/` to serve the app on a static host.
For GitHub Pages, build with `npm ci && npm run build:static` and use
`dist-static/` as the Pages deployment artifact. Asset paths are relative, so
the build also works under a repository path such as `/clue-writer/`.

## Editing and export

- The header holds puzzle details and completion stats. On desktop, both lists
  fill the remaining viewport height with independent scrolling.
- **Open puzzle** imports a local `.txt` file. **Open Creative Cloud sample** on the
  welcome screen loads the configured sample.
- The header style button switches between Light and Dark. Dark is the default;
  the selected style is saved in this browser independently of the puzzle draft.
  Both styles use a neutral grayscale palette.
- The left pane lists Across and Down answers with editable clues. Select an answer
  or focus its clue to populate the right pane. Search filters answers, clue text,
  numbers, and directions.
- Suggestions combine occurrences in both datasets. Clicking a suggestion copies
  its representative wording into the selected clue; it remains editable.
- The clue library search filters historical suggestions by wording while retaining
  their frequency order.
- A single draft, including original puzzle text and edits, is saved in this browser's
  local storage. Reloading restores it. Opening another puzzle asks for confirmation
  before replacing it. Private browsing, clearing site data, or switching origins can
  remove or hide that draft; export to keep a durable copy.
- **Export .txt** downloads an Across Lite text file. Metadata, the grid, untouched
  clues, indentation, and line endings are preserved. Empty edited clues become
  `<<NO CLUE>>`. The original file is never overwritten.

Supported input is tagged Across Lite text V1/V2 with rectangular letter grids and
`.` blocks, plus one clue line per entry in grid order. Binary `.puz` files,
rebus cells, and other specialized grid encodings are not supported. Single-line
clues cannot contain standalone section tags such as `<DOWN>`.

## Frequency and representative wording

Answers match after Unicode NFKC normalization, uppercasing, and removal of
non-letter/non-number characters (symbol-only answers retain their symbols).
Clue grouping uses NFKC normalization, lowercasing,
Unicode punctuation removal, and whitespace collapsing. Symbols such as `+` remain
significant.

Each group's displayed frequency is the sum of all its occurrences across both
datasets. Its displayed and selected wording is the **most frequent exact
capitalization/punctuation variant** (after trimming surrounding whitespace).
Ties use English alphabetical collation, then exact character ordering as a stable
fallback. Groups sort by total frequency descending, then their representative
wording alphabetically. The displayed wording preserves the capitalization and
punctuation from the source dataset exactly. The tooltip reports how many exact
variants were combined.

The processed datasets now preserve clue capitalization from the raw NYT snapshots.
Frequencies describe these datasets, not an exhaustive historical NYT archive.

Puzzle edits stay in the browser. The static build downloads clue index files
from the site hosting the app. The app uses no external fonts, analytics, or
services. Dataset rights are separate from the application; review them before
publishing or redistributing the corpus.

## Checks

```sh
npm test
npm run build
```

Tests cover numbering, blocks, import/export preservation, invalid input, normalized
frequency grouping, representative-wording tie-breaking, combined-source indexing,
cache reuse, and rebuilding after source changes.

# Sudoku

A Sudoku app that runs entirely in your browser. You can play generated puzzles, type in a puzzle from a newspaper or book, or scan one from a photo or screenshot. It solves any valid puzzle instantly. Nothing is sent to a server: puzzle generation, solving and image recognition all happen on your device. After the first visit it works offline, scanning included.

**Live site:** https://dilip3936.github.io/sudoku/

## Features

- **Play:** select a cell by clicking or tapping, then type a digit or use the number pad; arrow keys move the selection. The selected cell's row, column, box and matching digits are highlighted, and digits that clash with another cell are marked in red with a wavy underline.
- **Helpers:** undo, erase, hints, a timer, and a count of how many of each digit are still to place. The game is saved in the browser, so a reload carries on where you left off.
- **New puzzles:** easy, medium and hard puzzles are generated on the device, each with exactly one solution.
- **Enter your own:** type the clues of any puzzle and press Start. The app checks that the clues can actually be solved.
- **Scan a puzzle:** press Scan, or drop or paste an image anywhere on the page. The digits appear on the board as they are read. If the scanner is unsure about a digit, the cell gets a dashed outline so you can check it against the photo before starting.
- **Solve:** fills in the solution instantly, or step by step so you can watch the solver work.
- **Offline and installable:** after the first visit, everything (including the image and OCR engines) is stored on the device, and the app can be installed like a native app.
- **Light and dark themes:** follows your system setting, or pin either one in Settings. The layout works on phones down to 320px wide.

## Running locally

You need [Node.js](https://nodejs.org/) 20.19+ or 22.12+ (with npm).

```sh
git clone https://github.com/Dilip3936/sudoku.git
cd sudoku
npm install
npm run dev
```

Then open http://localhost:5173/sudoku/.

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with live reload. |
| `npm run build` | Production build into `dist/`. |
| `npm run preview` | Serves the production build at http://localhost:4173/sudoku/. Use this to try the offline mode: the service worker only runs in the production build. |
| `npm run lint` | Checks the code with ESLint. |
| `npm run ocr:eval` | Measures OCR accuracy on a folder of test images (see [Measuring OCR accuracy](#measuring-ocr-accuracy)). |

## How it works

### Puzzles and solving

The solver keeps the digits still possible in each row, column and box as bitmasks, and always fills the empty cell with the fewest options first, backtracking when it reaches a dead end. Even the hardest known puzzles take a few milliseconds. The same search can count solutions, which the app uses to tell whether a puzzle has no solution, exactly one, or several.

New puzzles start from a random solved grid: the three diagonal 3×3 boxes are filled with shuffled digits (they don't affect each other), and the solver completes the rest. Digits are then removed one at a time in random order, and a removal is kept only if the puzzle still has exactly one solution. Difficulty is set by how many clues remain: about 40 for easy, 32 for medium and 26 for hard.

### Reading a puzzle from an image

Image processing uses [OpenCV.js](https://docs.opencv.org/4.x/d5/d10/tutorial_js_root.html) and digit recognition uses [Tesseract.js](https://github.com/naptha/tesseract.js):

1. **Prepare the image.** It is drawn on a white background (so transparent images work) and scaled down to at most 2000px on its longest side.
2. **Find the grid.** After blurring and adaptive thresholding, the largest outline that is a roughly square, convex four-sided shape is taken as the grid. If the grid touches the edge of the image, a border is added and the search repeated.
3. **Straighten it.** A perspective transform turns the grid into a flat, top-down square. Small boards are enlarged so every cell is at least 48px across.
4. **Separate digits from the grid.** The board is converted to black and white, ignoring marks much paler than the ink (such as highlighter). Long straight lines and anything spanning more than two cells are removed as grid lines. The actual grid-line positions are measured, so slightly uneven or hand-drawn grids still line up.
5. **Assign digits to cells.** Each remaining blob of ink goes to the cell containing its centre, so a digit that strays over a cell boundary isn't cut in half. Each digit is then centred and scaled to a standard size.
6. **Recognise the digits.** Tesseract reads each digit, restricted to 1–9. A result counts as unsure if it isn't a single digit or its confidence is below 60%.
7. **Check the result.** If no digit is unsure and the puzzle can be solved, it starts straight away. Otherwise the board stays editable, with the doubtful cells outlined.

Printed puzzles are read very reliably. Handwritten digits are much harder, so expect to correct a few.

### Offline support

A service worker, generated by [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) (Workbox), downloads and stores every file the app needs on the first visit: about 20 MB, mostly the OpenCV and Tesseract engines and the English OCR model. Files are tracked by content hash, so a new release only re-downloads the files that changed. The Tesseract files are served from `public/tesseract/` rather than a CDN so they can be cached. They match the installed `tesseract.js` version, so copy them again from `node_modules` if you upgrade it.

### Design

The look is meant to feel like pencil on a puzzle-book page: paper and graphite ink, a yellow highlighter for the selected cell and a red pencil for clashes. It uses a single typeface, [Recursive](https://www.recursive.design/), in two styles: the puzzle's clues in its crisp, printed style and your own entries in its casual, handwritten-like style. The CSS follows Google Chrome's [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance): `light-dark()` colours, native popovers for menus, container queries, visible keyboard focus, and animations that respect reduced-motion settings.

## Project structure

```text
src/
  App.jsx              Game state, layout, and the scan, hint and solve actions
  components/          Board, number pad, settings popover, icons
  hooks/               Scanning, colour scheme and offline-status hooks
  utils/
    sudoku.js          Solver, solution counting, puzzle generator, conflict checks
    processing.js      OCR pipeline (grid detection, digit extraction, recognition)
    loadOpenCv.js      Loads OpenCV.js on first use
  css/app.css          All styles
public/
  opencv.js            OpenCV.js build
  tesseract/           Tesseract.js worker, WebAssembly core and English model
scripts/
  ocr-eval.mjs         OCR accuracy evaluator (runs in Node)
```

## Measuring OCR accuracy

`scripts/ocr-eval.mjs` runs the same OCR pipeline in Node and compares the result with known answers. For each image it reports correct, missing, wrong and extra digits, and how many cells were marked as unsure.

Put your test images in a folder together with an `expected.json` that gives the correct grid for each image, as nine strings of nine digits with `0` for an empty cell:

```json
{
  "puzzle.png": [
    "530070000", "600195000", "098000060",
    "800060003", "400803001", "700020006",
    "060000280", "000419005", "000080079"
  ]
}
```

Then run:

```sh
npm run ocr:eval -- --dir path/to/folder
```

Add `--out <dir>` to also save the straightened board and the digit images given to Tesseract. The evaluator needs Python 3 with [Pillow](https://pypi.org/project/pillow/) to decode images. Tesseract downloads its English model on the first run.

## Roadmap

- Pencil marks for noting candidate digits in a cell
- Grading difficulty by the solving techniques a puzzle needs, not just its number of clues
- Better recognition of handwritten digits, for example with a small neural network
- Other grid sizes beyond 9×9
- An Android app (to learn mobile development)

## Credits

- [OpenCV.js](https://opencv.org/) (Apache 2.0) for image processing
- [Tesseract.js](https://github.com/naptha/tesseract.js) and the Tesseract English model (Apache 2.0) for digit recognition
- [Recursive](https://www.recursive.design/) by Arrow Type (SIL Open Font License)

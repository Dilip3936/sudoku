import { createWorker } from 'tesseract.js';

// NOTE: in the shipped opencv.js, Mat.clone() returns a second handle to the
// SAME pixel data. Use copyMat() whenever an independent copy is needed.
function copyMat(src, cv) {
  const dst = new cv.Mat();
  src.copyTo(dst);
  return dst;
}

function orderPoints(pts) {
  // tl has the smallest x+y, br the largest; tr has the largest x-y, bl the smallest.
  const sum = pts.map(([x, y]) => x + y);
  const diff = pts.map(([x, y]) => x - y);
  return [
    pts[sum.indexOf(Math.min(...sum))],
    pts[diff.indexOf(Math.max(...diff))],
    pts[sum.indexOf(Math.max(...sum))],
    pts[diff.indexOf(Math.min(...diff))],
  ];
}

function fourPointTransform(src, pts, cv) {
  const [tl, tr, br, bl] = orderPoints(pts);
  const width = Math.round(Math.max(Math.hypot(br[0] - bl[0], br[1] - bl[1]), Math.hypot(tr[0] - tl[0], tr[1] - tl[1])));
  const height = Math.round(Math.max(Math.hypot(tr[0] - br[0], tr[1] - br[1]), Math.hypot(tl[0] - bl[0], tl[1] - bl[1])));

  const srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [...tl, ...tr, ...br, ...bl]);
  const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width - 1, 0, width - 1, height - 1, 0, height - 1]);
  const M = cv.getPerspectiveTransform(srcPts, dstPts);
  const warped = new cv.Mat();
  cv.warpPerspective(src, warped, M, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar());
  srcPts.delete(); dstPts.delete(); M.delete();
  return warped;
}

// A usable grid outline must be a reasonably large, convex, roughly square quadrilateral.
function isPlausibleGrid(approx, cv) {
  if (approx.rows !== 4 || !cv.isContourConvex(approx)) return false;
  const pts = [0, 1, 2, 3].map(i => [approx.intAt(i, 0), approx.intAt(i, 1)]);
  const sides = pts.map((p, i) => Math.hypot(p[0] - pts[(i + 1) % 4][0], p[1] - pts[(i + 1) % 4][1]));
  return Math.min(...sides) / Math.max(...sides) > 0.5;
}

// Returns the four corner points of the largest plausible grid outline, or null.
function findPuzzleOutline(gray, cv) {
  const blurred = new cv.Mat();
  const thresh = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  cv.GaussianBlur(gray, blurred, new cv.Size(7, 7), 3);
  cv.adaptiveThreshold(blurred, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 11, 2);
  cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

  const minArea = 0.1 * gray.rows * gray.cols;
  let best = null;
  let bestArea = minArea;
  for (let i = 0; i < contours.size(); ++i) {
    const cnt = contours.get(i);
    const area = cv.contourArea(cnt, false);
    if (area > bestArea) {
      const approx = new cv.Mat();
      cv.approxPolyDP(cnt, approx, 0.02 * cv.arcLength(cnt, true), true);
      if (isPlausibleGrid(approx, cv)) {
        best = [0, 1, 2, 3].map(j => [approx.intAt(j, 0), approx.intAt(j, 1)]);
        bestArea = area;
      }
      approx.delete();
    }
    cnt.delete();
  }
  blurred.delete(); thresh.delete(); contours.delete(); hierarchy.delete();
  return best;
}

// Larger images are scaled down before processing. Phone photos (12+ MP) gain nothing in
// accuracy at full size, but are several times slower and can exhaust OpenCV.js memory.
export const MAX_IMAGE_SIDE = 2000;

// Finds the Sudoku grid and returns a top-down grayscale view of it. Caller owns `warped`.
export function locatePuzzle(src, cv) {
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  let image = gray;
  let points = findPuzzleOutline(gray, cv);

  // Grids that touch the image edge have no closed outline; a black frame gives them one.
  if (!points) {
    image = new cv.Mat();
    cv.copyMakeBorder(gray, image, 25, 25, 25, 25, cv.BORDER_CONSTANT, new cv.Scalar(0));
    points = findPuzzleOutline(image, cv);
  }

  const warped = points ? fourPointTransform(image, points, cv) : null;
  if (image !== gray) image.delete();
  gray.delete();
  if (!warped) throw new Error('Could not find the Sudoku grid in this image.');
  return { warped };
}

// Positions of the 10 grid lines along one axis. A grid line crosses the whole board, so it shows up
// as a strong peak in the ink profile near where an evenly spaced line would be. Hand-drawn grids
// can be quite uneven; if no clear peak is found, the even position is used.
function gridLinePositions(bin, alongX, cv) {
  const sums = new cv.Mat();
  cv.reduce(bin, sums, alongX ? 0 : 1, cv.REDUCE_SUM, cv.CV_32S);
  const profile = sums.data32S;
  const length = profile.length, step = length / 9;
  const fullLine = 255 * (alongX ? bin.rows : bin.cols);
  const positions = [0];
  for (let k = 1; k < 9; k++) {
    let best = Math.round(k * step);
    for (let i = Math.round((k - 0.4) * step); i <= Math.round((k + 0.4) * step); i++) {
      if (profile[i] > profile[best]) best = i;
    }
    positions.push(profile[best] > 0.3 * fullLine ? best : Math.round(k * step));
  }
  positions.push(length);
  sums.delete();
  return positions;
}

// Binary image of the board (ink = 255) with long horizontal/vertical grid lines removed,
// plus the detected grid-line positions.
function binarizeWithoutGrid(warped, cellW, cellH, cv) {
  const gray = copyMat(warped, cv);
  if (cv.mean(gray)[0] < 128) cv.bitwise_not(gray, gray); // light-on-dark boards -> dark ink on light
  const bin = new cv.Mat();
  const block = Math.max(3, Math.round(Math.min(cellW, cellH) / 2)) | 1;
  cv.adaptiveThreshold(gray, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, block, 10);
  // Ink must also be clearly darker than the paper, so pale marks (highlighter, shaded cells)
  // are not mistaken for digits. The cut-off sits halfway between the board-wide ink/paper split
  // and the paper itself, which keeps the lighter edges of thin strokes.
  const dark = new cv.Mat();
  const split = cv.threshold(gray, dark, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
  cv.threshold(gray, dark, (split + cv.mean(gray)[0]) / 2, 255, cv.THRESH_BINARY_INV);
  cv.bitwise_and(bin, dark, bin);
  dark.delete();
  const xs = gridLinePositions(bin, true, cv);
  const ys = gridLinePositions(bin, false, cv);

  // Grid lines span far more than a digit does, so opening with a ~cell-long kernel keeps only lines.
  const lines = new cv.Mat();
  const vertical = new cv.Mat();
  const hKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(Math.round(cellW * 0.75), 1));
  const vKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(1, Math.round(cellH * 0.75)));
  const grow = cv.Mat.ones(3, 3, cv.CV_8U);
  cv.morphologyEx(bin, lines, cv.MORPH_OPEN, hKernel);
  cv.morphologyEx(bin, vertical, cv.MORPH_OPEN, vKernel);
  cv.bitwise_or(lines, vertical, lines);
  cv.dilate(lines, lines, grow);

  // Curved (e.g. hand-drawn) lines survive the opening above. They are still part of the one big
  // connected grid structure, so everything connected to a blob spanning several cells is removed too.
  const labels = new cv.Mat(), stats = new cv.Mat(), centroids = new cv.Mat();
  const n = cv.connectedComponentsWithStats(bin, labels, stats, centroids, 8, cv.CV_32S);
  const isGrid = new Uint8Array(n);
  for (let i = 1; i < n; i++) isGrid[i] = stats.intAt(i, 2) > 2 * cellW || stats.intAt(i, 3) > 2 * cellH;
  const lab = labels.data32S, lineData = lines.data;
  for (let p = 0; p < lab.length; p++) if (isGrid[lab[p]]) lineData[p] = 255;
  cv.subtract(bin, lines, bin);

  labels.delete(); stats.delete(); centroids.delete();
  gray.delete(); lines.delete(); vertical.delete(); hKernel.delete(); vKernel.delete(); grow.delete();
  return { bin, xs, ys };
}

// Index of the cell (0-8) containing `v`, and how far across that cell it is (0-1).
function locate(v, lines) {
  let i = 0;
  while (i < 8 && v >= lines[i + 1]) i++;
  return [i, (v - lines[i]) / (lines[i + 1] - lines[i])];
}

const GLYPH_SIZE = 48; // longest side of the digit in the OCR image
const CANVAS_SIZE = 80;

// Renders the given components as a black-on-white digit, centred and scaled.
function renderGlyph(labels, ids, [x0, y0, x1, y1], cv) {
  const gw = x1 - x0, gh = y1 - y0, stride = labels.cols, lab = labels.data32S;
  const digit = new cv.Mat(gh, gw, cv.CV_8U, new cv.Scalar(255));
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (ids.has(lab[(y + y0) * stride + x + x0])) digit.data[y * gw + x] = 0;
    }
  }
  const scale = GLYPH_SIZE / Math.max(gw, gh);
  const sw = Math.max(1, Math.round(gw * scale)), sh = Math.max(1, Math.round(gh * scale));
  const resized = new cv.Mat();
  cv.resize(digit, resized, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA);
  const glyph = new cv.Mat(CANVAS_SIZE, CANVAS_SIZE, cv.CV_8U, new cv.Scalar(255));
  const roi = glyph.roi(new cv.Rect((CANVAS_SIZE - sw) >> 1, (CANVAS_SIZE - sh) >> 1, sw, sh));
  resized.copyTo(roi);
  roi.delete(); resized.delete(); digit.delete();
  return glyph;
}

// Finds the digit in each of the 81 cells. Returns an array of glyph Mats (caller owns them),
// with null for cells judged empty.
//
// Ink blobs are found on the whole board and assigned to the cell containing their centre,
// so a digit that strays over an (uneven, e.g. hand-drawn) cell boundary isn't cut in half.
// Blobs centred near a cell edge are leftover grid-line fragments and are ignored.
export function extractDigitCells(warped, cv) {
  // Enlarge small boards first: thresholding a smoothly upscaled image gives much cleaner digit
  // shapes than enlarging the tiny binary digit afterwards.
  const scale = Math.max(1, 48 / (Math.min(warped.cols, warped.rows) / 9));
  const board = new cv.Mat();
  cv.resize(warped, board, new cv.Size(0, 0), scale, scale, scale > 1 ? cv.INTER_CUBIC : cv.INTER_NEAREST);
  const cellW = board.cols / 9, cellH = board.rows / 9;
  const { bin, xs, ys } = binarizeWithoutGrid(board, cellW, cellH, cv);
  board.delete();
  const labels = new cv.Mat(), stats = new cv.Mat(), centroids = new cv.Mat();
  const n = cv.connectedComponentsWithStats(bin, labels, stats, centroids, 8, cv.CV_32S);

  const found = Array.from({ length: 81 }, () => ({ ids: new Set(), box: [Infinity, Infinity, 0, 0], ink: 0 }));
  const minArea = Math.max(3, cellW * cellH * 0.002);
  for (let i = 1; i < n; i++) {
    const [x, y, w, h, area] = [0, 1, 2, 3, 4].map(j => stats.intAt(i, j));
    if (area < minArea || w > cellW * 0.9 || h > cellH * 0.9) continue;
    const [col, fx] = locate(x + w / 2, xs);
    const [row, fy] = locate(y + h / 2, ys);
    if (fx < 0.15 || fx > 0.85 || fy < 0.15 || fy > 0.85) continue;
    const cell = found[row * 9 + col];
    cell.ids.add(i);
    cell.ink += area;
    cell.box = [Math.min(cell.box[0], x), Math.min(cell.box[1], y), Math.max(cell.box[2], x + w), Math.max(cell.box[3], y + h)];
  }

  const cells = found.map(({ ids, box, ink }) => {
    const isDigit = ids.size && box[3] - box[1] >= cellH * 0.25 && ink >= cellW * cellH * 0.01;
    return isDigit ? renderGlyph(labels, ids, box, cv) : null;
  });
  bin.delete(); labels.delete(); stats.delete(); centroids.delete();
  return cells;
}

export function matToDataUrl(mat, cv) {
  const canvas = document.createElement('canvas');
  cv.imshow(canvas, mat);
  return canvas.toDataURL();
}

// In the browser every OCR file is served by this site (public/tesseract/), so the service worker
// can keep them for offline use. Node (scripts/ocr-eval.mjs) uses tesseract.js's defaults, which
// download the same eng model.
function ocrFileOptions() {
  if (typeof document === 'undefined') return {};
  const dir = new URL(`${import.meta.env.BASE_URL}tesseract/`, document.baseURI).href;
  return {
    workerPath: dir + 'worker.min.js',
    corePath: dir, // tesseract.js picks the SIMD or plain build from this folder
    langPath: dir,
    gzip: false,
    cacheMethod: 'none', // the service worker already caches the model
  };
}

// One OCR worker is reused across extractions.
let workerPromise = null;
function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker('eng', 1, ocrFileOptions());
      await worker.setParameters({
        tessedit_char_whitelist: '123456789',
        // "Single word" mode: the "single character" mode (10) returns nothing for many clean 9s and 4s.
        tessedit_pageseg_mode: '8',
      });
      return worker;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

export async function terminateOcrWorker() {
  if (!workerPromise) return;
  const worker = await workerPromise;
  workerPromise = null;
  await worker.terminate();
}

const MIN_CONFIDENCE = 60;

// Reads the digit in each non-empty cell. Returns { grid, uncertain } (both 9x9).
// A cell is uncertain when it has ink but OCR gave no single digit, or gave one with low confidence.
// Cells are not deleted here; the caller owns them.
// `onProgress(done, total, index, digit)` is called after each non-empty cell (digit 0 = unreadable).
export async function recognizeDigits(cells, cv, toImage = mat => matToDataUrl(mat, cv), onProgress) {
  const worker = await getWorker();
  const values = [];
  const uncertain = [];
  const total = cells.filter(Boolean).length;
  let done = 0;
  for (const cell of cells) {
    if (!cell) {
      values.push(0);
      uncertain.push(false);
      continue;
    }
    let digits = '';
    let confidence = 0;
    try {
      const { data } = await worker.recognize(toImage(cell));
      digits = data.text.replace(/[^1-9]/g, '');
      confidence = data.confidence;
    } catch (error) {
      console.error('OCR failed for a cell:', error);
    }
    const ok = digits.length === 1;
    values.push(ok ? Number(digits) : 0);
    uncertain.push(!ok || confidence < MIN_CONFIDENCE);
    onProgress?.(++done, total, values.length - 1, values[values.length - 1]);
  }
  const toGrid = arr => Array.from({ length: 9 }, (_, r) => arr.slice(r * 9, r * 9 + 9));
  return { grid: toGrid(values), uncertain: toGrid(uncertain) };
}

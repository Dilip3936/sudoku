// Runs the OCR pipeline from src/utils/processing.js on sample_sudoku/ and compares
// the result with sample_sudoku/expected.json.
//
//   npm run ocr:eval                      # all samples
//   npm run ocr:eval -- 2.png 7.png       # selected samples
//   npm run ocr:eval -- --out /some/dir   # also write warped boards and cell montages
//   npm run ocr:eval -- --dir /other/set  # use another folder of images + expected.json
//
// Requires python3 with Pillow (used only to decode png/gif/webp files).
// Uses the same OpenCV build as the app (public/opencv.js). The OCR model is downloaded
// by tesseract.js on first run and cached in node_modules/.cache/ocr-eval.
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = name => {
  const i = args.indexOf(name);
  return i >= 0 ? path.resolve(args.splice(i, 2)[1]) : null;
};
const outDir = option('--out');
const sampleDir = option('--dir') ?? path.join(root, 'sample_sudoku'); // must contain expected.json
if (!fs.existsSync(path.join(sampleDir, 'expected.json'))) {
  console.error(`No expected.json in ${sampleDir}.\n` +
    'Pass a folder of test images with an expected.json: npm run ocr:eval -- --dir <folder>');
  process.exit(1);
}
if (outDir) fs.mkdirSync(outDir, { recursive: true });

// --- load the app's OpenCV build ---
const cvFile = path.join(root, 'public/opencv.js');
const cvModule = new Module(cvFile);
cvModule.filename = cvFile;
cvModule.paths = Module._nodeModulePaths(path.dirname(cvFile));
cvModule._compile(fs.readFileSync(cvFile, 'utf8'), cvFile);
// The Emscripten module is "thenable", so it must be wrapped before resolving or await never returns.
const { cv } = await new Promise(resolve => {
  const instance = cvModule.exports;
  if (instance.Mat) resolve({ cv: instance });
  else instance.onRuntimeInitialized = () => resolve({ cv: instance });
});

// tesseract.js in Node caches the model in the working directory by default.
const cacheDir = path.join(root, 'node_modules/.cache/ocr-eval');
fs.mkdirSync(cacheDir, { recursive: true });
process.chdir(cacheDir);

const { locatePuzzle, extractDigitCells, recognizeDigits, terminateOcrWorker, MAX_IMAGE_SIDE } =
  await import('../src/utils/processing.js');

// --- image helpers ---
function decode(file) {
  const py = `from PIL import Image
import sys, struct
src = Image.open(sys.argv[1]).convert('RGBA')
im = Image.new('RGBA', src.size, (255, 255, 255, 255))  # like the app: transparent -> white
im.alpha_composite(src)
scale = min(1, int(sys.argv[2]) / max(im.size))  # like the app: shrink very large images
if scale < 1:
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.BILINEAR)
sys.stdout.buffer.write(struct.pack('<II', *im.size) + im.tobytes())`;
  const p = spawnSync('python3', ['-I', '-c', py, file, String(MAX_IMAGE_SIDE)], { maxBuffer: 256 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(p.stderr.toString());
  const width = p.stdout.readUInt32LE(0), height = p.stdout.readUInt32LE(4);
  return cv.matFromArray(height, width, cv.CV_8UC4, p.stdout.subarray(8));
}

function crc32(buf) {
  let crc = -1;
  for (const b of buf) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

function grayPng(mat) {
  const { cols: w, rows: h } = mat;
  const raw = Buffer.alloc(h * (w + 1));
  for (let y = 0; y < h; y++) raw.set(mat.data.subarray(y * w, y * w + w), y * (w + 1) + 1);
  const chunk = (type, data) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    out.write(type, 4);
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function montage(cells) {
  const tile = Math.max(0, ...cells.map(c => (c ? c.cols : 0))) + 8;
  const m = new cv.Mat(9 * tile, 9 * tile, cv.CV_8U, new cv.Scalar(128));
  cells.forEach((cell, i) => {
    if (!cell) return;
    const roi = m.roi(new cv.Rect((i % 9) * tile, Math.floor(i / 9) * tile, cell.cols, cell.rows));
    cell.copyTo(roi);
    roi.delete();
  });
  return m;
}

// --- run ---
const expected = JSON.parse(fs.readFileSync(path.join(sampleDir, 'expected.json'), 'utf8'));
const files = (args.length ? args : Object.keys(expected).filter(f => !f.startsWith('_')))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const total = { givens: 0, correct: 0, missing: 0, wrong: 0, extra: 0, flagged: 0, flaggedErrors: 0, errors: 0 };
const rows = [];
for (const file of files) {
  const want = expected[file].join('').split('').map(Number);
  const r = { file, givens: 0, correct: 0, missing: 0, wrong: 0, extra: 0, flagged: 0, flaggedErrors: 0, errors: 0, note: '' };
  const src = decode(path.join(sampleDir, file));
  let cells = [];
  try {
    const { warped } = locatePuzzle(src, cv);
    cells = extractDigitCells(warped, cv);
    if (outDir) {
      const base = path.join(outDir, file.replace(/\.[^.]+$/, ''));
      fs.writeFileSync(`${base}-warped.png`, grayPng(warped));
      const m = montage(cells);
      fs.writeFileSync(`${base}-cells.png`, grayPng(m));
      m.delete();
    }
    warped.delete();
    const { grid, uncertain } = await recognizeDigits(cells, cv, grayPng);
    const got = grid.flat(), flags = uncertain.flat();
    want.forEach((w, i) => {
      const g = got[i];
      const isError = g !== w;
      if (w) r.givens++;
      if (w && g === w) r.correct++;
      else if (w && !g) r.missing++;
      else if (w) r.wrong++;
      else if (g) r.extra++;
      if (flags[i]) { r.flagged++; if (isError) r.flaggedErrors++; }
      if (isError) r.errors++;
    });
  } catch (e) {
    r.note = 'FAILED: ' + (e?.message ?? `OpenCV exception ${e}`);
    r.givens = want.filter(Boolean).length;
    r.missing = r.errors = r.givens;
  }
  cells.forEach(c => c && c.delete());
  src.delete();
  rows.push(r);
  for (const k of Object.keys(total)) total[k] += r[k];
}
await terminateOcrWorker();

const pad = (v, n) => String(v).padStart(n);
console.log('sample     givens correct missing wrong extra | flagged (of which errors) | unflagged errors');
for (const r of [...rows, { file: 'TOTAL', ...total }]) {
  console.log(`${r.file.padEnd(10)} ${pad(r.givens, 6)} ${pad(r.correct, 7)} ${pad(r.missing, 7)} ${pad(r.wrong, 5)} ${pad(r.extra, 5)} | ` +
    `${pad(r.flagged, 7)} ${pad(`(${r.flaggedErrors})`, 16)} | ${pad(r.errors - r.flaggedErrors, 16)}${r.note ? '  ' + r.note : ''}`);
}

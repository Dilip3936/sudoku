import { useEffect, useRef, useState } from 'react';
import { locatePuzzle, extractDigitCells, recognizeDigits, matToDataUrl, MAX_IMAGE_SIDE } from '../utils/processing';
import { loadOpenCv } from '../utils/loadOpenCv';

// Draws the image on white (transparent pixels would otherwise read as black), shrinking very
// large photos first. ImageBitmap decoding also matches scripts/ocr-eval.mjs: on a dark handwritten
// photo an <img> element downscaled just differently enough for grid detection to fail.
function bitmapToCanvas(bitmap) {
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Reads a Sudoku from an image file.
// onStart() fires once the grid is found, onDigit(index, digit) as each cell is read,
// onDone(grid, uncertain) at the end and onError() on failure.
// Images can also be pasted anywhere on the page.
export function useScanner({ onStart, onDigit, onDone, onError, disabled }) {
  const [status, setStatus] = useState(null); // { kind: 'busy' | 'done' | 'error', text, progress? }
  const [preview, setPreview] = useState(null); // object URL of the scanned image
  const [cellImages, setCellImages] = useState([]);
  const busy = status?.kind === 'busy';

  const handlers = useRef();
  handlers.current = { onStart, onDigit, onDone, onError };

  async function scan(file) {
    if (!file || busy || disabled) return;
    if (file.type && !file.type.startsWith('image/')) {
      setStatus({ kind: 'error', text: 'That file isn’t an image. Choose a photo or screenshot of a puzzle.' });
      return;
    }
    let bitmap = null, src = null, warped = null, cells = [];
    try {
      try {
        bitmap = await createImageBitmap(file);
      } catch {
        throw new Error('This image couldn’t be opened. Try a PNG or JPEG.');
      }
      const url = URL.createObjectURL(file);
      setPreview(old => { if (old) URL.revokeObjectURL(old); return url; });
      setCellImages([]);
      setStatus({ kind: 'busy', text: 'Loading the scanner…' });
      const { cv } = await loadOpenCv();

      setStatus({ kind: 'busy', text: 'Finding the grid…' });
      await new Promise(r => setTimeout(r, 0)); // let the status paint before the heavy work
      src = cv.imread(bitmapToCanvas(bitmap));
      ({ warped } = locatePuzzle(src, cv));
      cells = extractDigitCells(warped, cv);
      setCellImages(cells.map(cell => (cell ? matToDataUrl(cell, cv) : null)));

      handlers.current.onStart();
      setStatus({ kind: 'busy', text: 'Reading digits…', progress: 0 });
      const { grid, uncertain } = await recognizeDigits(cells, cv, undefined, (done, total, index, digit) => {
        setStatus({ kind: 'busy', text: `Reading digits… ${done} of ${total}`, progress: done / total });
        handlers.current.onDigit(index, digit);
      });

      const found = grid.flat().filter(Boolean).length;
      const doubtful = uncertain.flat().filter(Boolean).length;
      setStatus({
        kind: 'done',
        text: `Read ${found} digit${found === 1 ? '' : 's'}` +
          (doubtful ? `; ${doubtful} need${doubtful === 1 ? 's' : ''} checking.` : '.'),
      });
      handlers.current.onDone(grid, uncertain);
    } catch (err) {
      handlers.current.onError?.();
      const message = err?.message ?? `Image processing failed (error ${err}).`;
      setStatus({
        kind: 'error',
        text: /grid/i.test(message)
          ? 'No Sudoku grid found. Make sure the whole grid is in the picture, flat and in focus.'
          : message,
      });
    } finally {
      [src, warped, ...cells].forEach(m => { if (m && !m.isDeleted()) m.delete(); });
      bitmap?.close();
    }
  }

  const scanRef = useRef(scan);
  scanRef.current = scan;
  useEffect(() => {
    function onPaste(e) {
      const item = [...(e.clipboardData?.items ?? [])].find(i => i.type.startsWith('image/'));
      if (item) scanRef.current(item.getAsFile());
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  return { scan, status, preview, cellImages, busy, clear: () => setStatus(null) };
}

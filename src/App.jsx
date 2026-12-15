import { useState, useRef, useEffect, useCallback } from 'react';
import Board from './components/Board';
import NumberPad from './components/NumberPad';
import Settings from './components/Settings';
import Icon from './components/Icon';
import { useScanner } from './hooks/useScanner';
import { useOffline } from './hooks/useOffline';
import {
  isBoardComplete, countSolutions, solveSudoku, solveSudokuVisual, findConflicts, generatePuzzle,
} from './utils/sudoku';
import './css/app.css';

const EMPTY = Array.from({ length: 9 }, () => Array(9).fill(0));
const STORAGE_KEY = 'sudoku-game-v2';
const LEVELS = ['easy', 'medium', 'hard', 'random'];
const SOURCE_LABELS = {
  easy: 'Easy puzzle', medium: 'Medium puzzle', hard: 'Hard puzzle',
  scan: 'Scanned puzzle', custom: 'Your puzzle', blank: 'Entering a puzzle',
};
const DEFAULT_SETTINGS = { showConflicts: true, animate: false, delay: 40 };

// A cell is { value, readOnly, uncertain }. Read-only cells are the puzzle's clues.
function createBoard(puzzle, locked = true) {
  return puzzle.map(row => row.map(value => ({ value, readOnly: locked && value !== 0, uncertain: false })));
}

// Each visit starts a new puzzle of random difficulty, unless the saved game is still in progress
// (the player has entered digits and it isn't solved yet); settings always carry over.
function loadSaved() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch { /* ignore broken saves */ }
  if (saved?.board?.length === 9) {
    const hasEntries = saved.board.flat().some(cell => !cell.readOnly && cell.value);
    const finished = saved.locked && isBoardComplete(saved.board);
    if (hasEntries && !finished) return saved;
  }
  const { puzzle, difficulty } = generatePuzzle('random');
  return { initialPuzzle: puzzle, board: createBoard(puzzle), locked: true, source: difficulty, settings: saved?.settings };
}

const formatTime = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function App() {
  const [saved] = useState(loadSaved);
  const [initialPuzzle, setInitialPuzzle] = useState(saved.initialPuzzle);
  const [board, setBoard] = useState(saved.board);
  const [locked, setLocked] = useState(saved.locked);
  const [source, setSource] = useState(saved.source ?? 'custom');
  const [elapsed, setElapsed] = useState(saved.elapsed ?? 0);
  const [hints, setHints] = useState(saved.hints ?? 0);
  const [solvedBySolver, setSolvedBySolver] = useState(saved.solvedBySolver ?? false);
  const [settings, setSettings] = useState({ ...DEFAULT_SETTINGS, ...saved.settings });
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState({ row: 4, col: 4 });
  const [message, setMessage] = useState(null); // { tone: 'note' | 'warn', text }
  const [solving, setSolving] = useState(false);
  const [scanned, setScanned] = useState(null); // digits arriving while a photo is read
  const [dragging, setDragging] = useState(false);
  const animationActive = useRef(false);
  const delayRef = useRef(settings.delay);
  delayRef.current = settings.delay;
  const offline = useOffline();

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(
      { initialPuzzle, board, locked, source, elapsed, hints, solvedBySolver, settings }));
  }, [initialPuzzle, board, locked, source, elapsed, hints, solvedBySolver, settings]);

  const conflicts = findConflicts(board);
  const hasWon = locked && isBoardComplete(board);
  const filled = board.flat().filter(c => c.value).length;
  const busy = solving || scanned !== null;

  // The clock runs while a locked puzzle is being played and the page is visible.
  useEffect(() => {
    if (!locked || hasWon || busy) return;
    const id = setInterval(() => { if (document.visibilityState === 'visible') setElapsed(s => s + 1); }, 1000);
    return () => clearInterval(id);
  }, [locked, hasWon, busy]);

  const setSetting = (key, value) => setSettings(s => ({ ...s, [key]: value }));

  // Replaces the whole board, e.g. for a new game or an import. Undo history starts over.
  function startBoard(puzzle, nextBoard, nextLocked, nextSource, nextMessage = null) {
    animationActive.current = false;
    setHistory([]);
    setInitialPuzzle(puzzle);
    setBoard(nextBoard);
    setLocked(nextLocked);
    setSource(nextSource);
    setElapsed(0);
    setHints(0);
    setSolvedBySolver(false);
    setMessage(nextMessage);
  }

  // A change the user can undo.
  const editBoard = useCallback(update => {
    setBoard(prev => {
      const next = update(prev);
      if (next !== prev) setHistory(h => [...h.slice(-199), prev]);
      return next;
    });
    setMessage(null);
  }, []);

  const setCellValue = useCallback((row, col, value) => {
    editBoard(prev => {
      const cell = prev[row][col];
      if (cell.readOnly || cell.value === value) return prev;
      return prev.map((r, ri) => r.map((c, ci) => (ri === row && ci === col ? { ...c, value, uncertain: false } : c)));
    });
  }, [editBoard]);

  const select = useCallback((row, col) => setSelected({ row, col }), []);

  function undo() {
    if (!history.length) return;
    setBoard(history[history.length - 1]);
    setHistory(h => h.slice(0, -1));
    setSolvedBySolver(false);
  }

  function newPuzzle(level) {
    document.getElementById('new-menu')?.hidePopover();
    const { puzzle, difficulty } = generatePuzzle(level);
    startBoard(puzzle, createBoard(puzzle), true, difficulty);
  }

  function blankBoard() {
    document.getElementById('new-menu')?.hidePopover();
    startBoard(EMPTY, createBoard(EMPTY, false), false, 'blank',
      { tone: 'note', text: 'Type in the clues from your puzzle, then press Start.' });
    setSelected({ row: 0, col: 0 });
  }

  function restart() {
    animationActive.current = false;
    editBoard(() => createBoard(initialPuzzle, locked));
    setSolvedBySolver(false);
  }

  function toggleLock() {
    if (locked) {
      setBoard(prev => prev.map(row => row.map(cell => ({ ...cell, readOnly: false }))));
      setLocked(false);
      setMessage({ tone: 'note', text: 'Change any clue, then press Start.' });
      return;
    }
    const solutions = countSolutions(board);
    if (solutions === 0) {
      setMessage({ tone: 'warn', text: 'These clues can’t all be right: the puzzle has no solution. Fix the marked cells first.' });
      return;
    }
    const clues = board.map(row => row.map(cell => cell.value));
    startBoard(clues, createBoard(clues), true, source === 'scan' ? 'scan' : 'custom', solutions > 1
      ? { tone: 'note', text: 'This puzzle has more than one solution, so the hints may differ from the answer you have in mind.' }
      : null);
  }

  function hint() {
    const solution = solveSudoku(board);
    if (!solution) {
      setMessage({ tone: 'warn', text: 'No hint possible: the clues contradict each other.' });
      return;
    }
    // Fix the selected cell if it is empty or wrong, otherwise a random empty or wrong cell.
    const open = [];
    board.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell.readOnly && cell.value !== solution[r][c].value) open.push([r, c]);
    }));
    if (!open.length) return;
    const [r, c] = open.find(([r, c]) => r === selected.row && c === selected.col)
      ?? open[Math.floor(Math.random() * open.length)];
    setSelected({ row: r, col: c });
    setCellValue(r, c, solution[r][c].value);
    setHints(h => h + 1);
  }

  async function solve() {
    if (solving) {
      animationActive.current = false; // "Stop" while animating
      return;
    }
    setMessage(null);
    if (!settings.animate) {
      const solution = solveSudoku(board);
      if (!solution) return setMessage({ tone: 'warn', text: 'This puzzle has no solution.' });
      editBoard(() => solution);
      setSolvedBySolver(true);
      return;
    }
    setHistory(h => [...h, board]);
    animationActive.current = true;
    setSolving(true);
    const solved = await solveSudokuVisual(board, setBoard, () => delayRef.current, () => animationActive.current);
    if (solved) setSolvedBySolver(true);
    else if (solved === null || animationActive.current) setMessage({ tone: 'warn', text: 'This puzzle has no solution.' });
    animationActive.current = false;
    setSolving(false);
  }

  // OCR results are only locked straight away when nothing looks wrong. Otherwise the board stays
  // editable with doubtful cells marked, so the user can fix them and then press Start.
  function handleScanned(grid, uncertain) {
    setScanned(null);
    const imported = grid.map((row, r) => row.map((value, c) => ({ value, readOnly: false, uncertain: uncertain[r][c] })));
    const doubtful = uncertain.flat().filter(Boolean).length;
    // No solution means a digit was misread. More than one can mean a clue was missed, but some
    // published puzzles really have several, so that only adds a note.
    const solutions = countSolutions(imported);
    const several = solutions > 1 ? ' It has more than one solution, so check no clue was missed.' : '';
    if (doubtful === 0 && solutions > 0) {
      startBoard(grid, createBoard(grid), true, 'scan', several ? { tone: 'note', text: several.trim() } : null);
      return;
    }
    startBoard(grid, imported, false, 'scan', {
      tone: 'warn',
      text: (doubtful ? `Check the ${doubtful} outlined cell${doubtful > 1 ? 's' : ''} against your photo. ` : '') +
        (solutions === 0 ? 'As read, the puzzle has no solution, so at least one digit is wrong. ' : '') +
        'Fix any mistakes, then press Start.' + several,
    });
  }

  const scanner = useScanner({
    disabled: solving,
    onStart: () => setScanned(Array(81).fill(0)),
    onDigit: (index, digit) => setScanned(s => s && s.map((v, i) => (i === index ? digit : v))),
    onDone: handleScanned,
    onError: () => setScanned(null),
  });
  const scannerRef = useRef(scanner);
  scannerRef.current = scanner;

  // Drop an image anywhere on the page to scan it.
  useEffect(() => {
    const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const over = e => { if (hasFiles(e)) { e.preventDefault(); setDragging(true); } };
    const leave = e => { if (!e.relatedTarget) setDragging(false); };
    const drop = e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      scannerRef.current.scan(e.dataTransfer.files[0]);
    };
    addEventListener('dragover', over);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => { removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, []);

  const networkNote = !offline.online ? 'Offline' : offline.supported && !offline.ready ? 'Saving for offline use…' : null;
  const scanStatus = scanner.status;

  let outcome = null;
  if (hasWon) {
    outcome = solvedBySolver
      ? 'Solved by the solver.'
      : `Solved in ${formatTime(elapsed)}${hints ? ` with ${hints} hint${hints > 1 ? 's' : ''}` : ''}.`;
  }

  return (
    <div className="app" data-dragging={dragging || undefined}>
      <header className="header">
        <h1 className="wordmark">Sudoku</h1>
        {networkNote && <span className="network-note" role="status">{networkNote}</span>}
        <nav className="header-actions" aria-label="Puzzle">
          <button type="button" className="header-button" popoverTarget="new-menu" disabled={busy}>
            <Icon name="plus" /> <span className="header-label">New</span>
          </button>
          <div id="new-menu" popover="auto" className="menu" aria-label="New puzzle">
            {LEVELS.map(level => (
              <button key={level} type="button" onClick={() => newPuzzle(level)}>
                {level === 'random' ? 'Any difficulty' : level[0].toUpperCase() + level.slice(1)}
              </button>
            ))}
            <hr />
            <button type="button" onClick={blankBoard}>Enter a puzzle by hand</button>
          </div>

          <label className="header-button" aria-disabled={scanner.busy || busy || undefined}>
            <Icon name="camera" /> <span className="header-label">Scan</span>
            <input type="file" accept="image/*" className="visually-hidden" disabled={scanner.busy || busy}
              aria-label="Scan a puzzle from a photo"
              onChange={e => { scanner.scan(e.target.files[0]); e.target.value = ''; }} />
          </label>

          <Settings settings={settings} setSetting={setSetting} solving={solving} offline={offline} />
        </nav>
      </header>

      <main className="layout">
        <section className="play" aria-label="Puzzle">
          <div className="board-bar">
            <h2>{scanned ? 'Reading your photo…' : SOURCE_LABELS[source]}</h2>
            {locked && !scanned && <span className="clock"><span className="visually-hidden">Time: </span>{formatTime(elapsed)}</span>}
          </div>
          <Board
            board={board}
            conflicts={settings.showConflicts ? conflicts : null}
            selected={selected}
            onSelect={select}
            onInput={setCellValue}
            disabled={busy}
            won={hasWon}
            editing={!locked}
            scanned={scanned}
          />
          <NumberPad
            board={board}
            onNumber={n => setCellValue(selected.row, selected.col, n)}
            onErase={() => setCellValue(selected.row, selected.col, 0)}
            onUndo={undo}
            canUndo={history.length > 0}
            onHint={hint}
            hintDisabled={!locked || hasWon}
            disabled={busy}
          />
        </section>

        <aside className="side" aria-label="Status and actions">
          <div className="status" aria-live="polite">
            {outcome && <p className="outcome">{outcome}</p>}
            {!outcome && !scanned && <p className="progress">{locked ? `${filled} of 81 filled` : `${filled} clues entered`}</p>}
            {!outcome && message && <p className="message" data-tone={message.tone}>{message.text}</p>}
          </div>

          <div className="actions">
            {locked
              ? (
                <button type="button" className="button button--primary" onClick={solve} disabled={!solving && (hasWon || scanned !== null)}>
                  {solving ? 'Stop' : 'Solve'}
                </button>
              )
              : (
                <button type="button" className="button button--primary" onClick={toggleLock} disabled={busy || filled === 0}>
                  Start
                </button>
              )}
            <div className="actions-secondary">
              {locked && (
                <button type="button" className="link-button" onClick={restart} disabled={busy}>
                  <Icon name="restart" size={16} /> Clear my entries
                </button>
              )}
              {locked && (
                <button type="button" className="link-button" onClick={toggleLock} disabled={busy}>
                  <Icon name="pencil" size={16} /> Edit the clues
                </button>
              )}
            </div>
          </div>

          {(scanStatus || scanner.preview) && (
            <div className="scan">
              {scanner.preview && <img src={scanner.preview} alt="The photo being scanned" className="scan-photo" />}
              {scanStatus && (
                <p className="scan-status" data-kind={scanStatus.kind} role="status">
                  {scanStatus.text}
                  {scanStatus.progress !== undefined && <progress value={scanStatus.progress} max="1" />}
                </p>
              )}
              {scanner.cellImages.length === 81 && (
                <details className="scan-debug">
                  <summary>What the scanner saw</summary>
                  <div className="scan-cells">
                    {scanner.cellImages.map((src, i) => (src ? <img key={i} src={src} alt="" /> : <span key={i} />))}
                  </div>
                </details>
              )}
            </div>
          )}
          {!scanStatus && !scanner.preview && (
            <p className="tip">Tip: drop or paste a photo of a puzzle anywhere on this page to scan it.</p>
          )}
        </aside>
      </main>

      {dragging && <div className="drop-overlay" aria-hidden="true"><p>Drop to scan this puzzle</p></div>}
    </div>
  );
}

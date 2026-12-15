export function isValidMove(board, row, col, num) {
  if (num === 0) return true; // 0 means empty, always valid

  // Check row
  for (let c = 0; c < 9; c++) {
    if (c !== col && board[row][c].value === num) return false;
  }
  // Check column
  for (let r = 0; r < 9; r++) {
    if (r !== row && board[r][col].value === num) return false;
  }
  // Check 3x3 box
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  for (let r = boxRow; r < boxRow + 3; r++) {
    for (let c = boxCol; c < boxCol + 3; c++) {
      if ((r !== row || c !== col) && board[r][c].value === num) return false;
    }
  }
  return true;
}

export function isBoardComplete(board) {
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const cell = board[row][col];
      if (cell.value === 0) return false;
      if (!isValidMove(board, row, col, cell.value)) return false;
    }
  }
  return true;
}

export function isBoardValid(board) {
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const cell = board[row][col];
      if (!isValidMove(board, row, col, cell.value)) return false;
    }
  }
  return true;
}


function cloneBoard(board) {
  return board.map(row => row.map(cell => ({ ...cell })));
}

// Animated solve: same strategy as the fast solver (always fill the cell with the fewest options),
// so most puzzles take a few hundred steps. Only read-only (given) cells are kept.
// `delay` is in ms, or a function returning it (read before every step).
// `isActive()` returning false stops it.
export async function solveSudokuVisual(board, setBoard, delay, isActive) {
  const grid = board.map(row => row.map(cell => ({ ...cell, value: cell.readOnly ? cell.value : 0 })));
  if (!isBoardValid(grid)) return null;
  const show = async () => {
    setBoard(cloneBoard(grid));
    await new Promise(res => setTimeout(res, typeof delay === 'function' ? delay() : delay));
  };

  async function solve() {
    let best = null, bestOptions = null;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (grid[r][c].value) continue;
        const options = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(n => isValidMove(grid, r, c, n));
        if (!bestOptions || options.length < bestOptions.length) { best = [r, c]; bestOptions = options; }
      }
    }
    if (!best) return true;
    const [r, c] = best;
    for (const n of bestOptions) {
      if (!isActive()) return false;
      grid[r][c].value = n;
      await show();
      if (await solve()) return true;
    }
    grid[r][c].value = 0;
    if (isActive()) await show();
    return false;
  }

  return solve();
}

// Cells whose value repeats in their row, column or box (9x9 array of booleans).
export function findConflicts(board) {
  return board.map((row, r) => row.map((cell, c) => cell.value !== 0 && !isValidMove(board, r, c, cell.value)));
}

const shuffle = arr => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// Number of clues to aim for; fewer clues is usually harder.
const CLUE_TARGETS = { easy: 40, medium: 32, hard: 26 };

// Makes a random puzzle with exactly one solution. Works offline and takes a few milliseconds.
export function generatePuzzle(difficulty = 'easy') {
  const level = CLUE_TARGETS[difficulty] ? difficulty : shuffle(Object.keys(CLUE_TARGETS))[0];
  // The three diagonal boxes don't constrain each other, so fill them randomly and solve the rest.
  const seed = new Array(81).fill(0);
  for (const box of [0, 4, 8]) {
    const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    digits.forEach((d, k) => {
      const r = Math.floor(box / 3) * 3 + Math.floor(k / 3), c = (box % 3) * 3 + (k % 3);
      seed[r * 9 + c] = d;
    });
  }
  const [full] = findSolutions(seed, 1);

  // Remove clues in random order as long as the solution stays unique.
  const puzzle = full.slice();
  let clues = 81;
  for (const i of shuffle([...Array(81).keys()])) {
    if (clues <= CLUE_TARGETS[level]) break;
    const value = puzzle[i];
    puzzle[i] = 0;
    if (findSolutions(puzzle, 2).length === 1) clues--;
    else puzzle[i] = value;
  }
  const to2D = flat => Array.from({ length: 9 }, (_, r) => flat.slice(r * 9, r * 9 + 9));
  return { puzzle: to2D(puzzle), solution: to2D(full), difficulty: level };
}

// Fast solver: candidates are kept as bitmasks per row/column/box, and the empty cell with the
// fewest candidates is always tried first. `values` is a flat array of 81 numbers (0 = empty).
// Returns up to `limit` solutions (flat arrays); [] means the puzzle has no solution.
export function findSolutions(values, limit = 1) {
  const grid = values.slice();
  const rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
  const boxOf = i => Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3);
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    const bit = 1 << grid[i], r = Math.floor(i / 9), c = i % 9, b = boxOf(i);
    if ((rows[r] | cols[c] | boxes[b]) & bit) return []; // clue conflict
    rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
  }

  const solutions = [];
  (function search() {
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81 && bestCount > 1; i++) {
      if (grid[i]) continue;
      const mask = ~(rows[Math.floor(i / 9)] | cols[i % 9] | boxes[boxOf(i)]) & 0x3fe;
      let count = 0;
      for (let m = mask; m; m &= m - 1) count++;
      if (count === 0) return; // dead end
      if (count < bestCount) { best = i; bestMask = mask; bestCount = count; }
    }
    if (best < 0) { solutions.push(grid.slice()); return; }

    const r = Math.floor(best / 9), c = best % 9, b = boxOf(best);
    for (let v = 1; v <= 9 && solutions.length < limit; v++) {
      const bit = 1 << v;
      if (!(bestMask & bit)) continue;
      grid[best] = v; rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
      search();
      grid[best] = 0; rows[r] &= ~bit; cols[c] &= ~bit; boxes[b] &= ~bit;
    }
  })();
  return solutions;
}

// 0 = no solution, 1 = unique, 2 = more than one. Every non-empty cell counts as a clue.
export function countSolutions(board) {
  return findSolutions(board.flat().map(cell => cell.value), 2).length;
}

// Solves the board, keeping read-only (given) cells fixed. Returns a new board or null.
export function solveSudoku(board) {
  if (!isBoardValid(board)) return null;
  const clues = board.flat().map(cell => (cell.readOnly ? cell.value : 0));
  const [solution] = findSolutions(clues, 1);
  if (!solution) return null;
  return board.map((row, r) => row.map((cell, c) => ({ ...cell, value: solution[r * 9 + c] })));
}
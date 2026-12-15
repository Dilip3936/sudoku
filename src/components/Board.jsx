import { useEffect, useRef } from 'react';

const MOVES = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
const box = (r, c) => Math.floor(r / 3) * 3 + Math.floor(c / 3);

// Cells are buttons rather than text inputs, so phones don't open their keyboard over the board.
// Keys: 1-9 enter a digit, 0/Backspace/Delete erase, arrows move.
// `scanned` (while a photo is being read) is an 81-item array of digits as they arrive.
// While `editing`, every digit on the board is a clue, so all of them look printed.
export default function Board({ board, conflicts, selected, onSelect, onInput, disabled, won, editing, scanned }) {
  const cellRefs = useRef([]);
  const { row: selRow, col: selCol } = selected;
  const selValue = scanned ? 0 : board[selRow][selCol].value;

  useEffect(() => {
    function onKeyDown(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Leave typing in form fields and open menus alone.
      if (e.target.closest?.('input, select, textarea, [popover]')) return;
      if (MOVES[e.key]) {
        e.preventDefault();
        const [dr, dc] = MOVES[e.key];
        const row = (selRow + dr + 9) % 9, col = (selCol + dc + 9) % 9;
        onSelect(row, col);
        if (e.target.closest?.('.board')) cellRefs.current[row * 9 + col]?.focus();
      } else if (!disabled && /^[1-9]$/.test(e.key)) {
        onInput(selRow, selCol, Number(e.key));
      } else if (!disabled && ['0', 'Backspace', 'Delete'].includes(e.key)) {
        e.preventDefault();
        onInput(selRow, selCol, 0);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selRow, selCol, onSelect, onInput, disabled]);

  return (
    <div className="board" role="grid" aria-label="Sudoku board" data-won={won || undefined}
      data-scanning={scanned ? true : undefined}>
      {board.map((row, r) => (
        <div className="board-row" role="row" key={r}>
          {row.map((cell, c) => {
            const i = r * 9 + c;
            const value = scanned ? scanned[i] : cell.value;
            const isSelected = !scanned && r === selRow && c === selCol;
            const state = scanned
              ? { 'data-arrived': value ? true : undefined }
              : {
                'data-given': cell.readOnly || (editing && value) || undefined,
                'data-selected': isSelected || undefined,
                'data-peer': (!isSelected && (r === selRow || c === selCol || box(r, c) === box(selRow, selCol))) || undefined,
                'data-same': (!isSelected && selValue && value === selValue) || undefined,
                'data-conflict': conflicts?.[r][c] || undefined,
                'data-uncertain': cell.uncertain || undefined,
              };
            return (
              <button
                key={c}
                ref={el => { cellRefs.current[i] = el; }}
                type="button"
                role="gridcell"
                className="cell"
                style={{ '--r': r, '--c': c }}
                {...state}
                tabIndex={isSelected ? 0 : -1}
                aria-selected={isSelected}
                aria-label={`Row ${r + 1}, column ${c + 1}: ${value || 'empty'}${cell.readOnly ? ', clue' : ''}` +
                  `${conflicts?.[r][c] ? ', clashes with another cell' : ''}${cell.uncertain ? ', please check this digit' : ''}`}
                onClick={() => !scanned && onSelect(r, c)}
              >
                {value || ''}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

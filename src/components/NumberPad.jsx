import Icon from './Icon';

export default function NumberPad({ board, onNumber, onErase, onUndo, canUndo, onHint, hintDisabled, disabled }) {
  // How many of each digit are still to place; a key fades once all nine are on the board.
  const left = Array(10).fill(9);
  board.flat().forEach(cell => { if (cell.value) left[cell.value]--; });

  return (
    <div className="pad">
      <div className="pad-keys" role="group" aria-label="Enter a digit">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => (
          <button key={n} type="button" className="key" onClick={() => onNumber(n)} disabled={disabled}
            data-done={left[n] <= 0 || undefined} aria-label={`${n}, ${Math.max(0, left[n])} left`}>
            {n}
            <span className="key-left" aria-hidden="true">{Math.max(0, left[n])}</span>
          </button>
        ))}
      </div>
      <div className="pad-tools" role="toolbar" aria-label="Edit">
        <button type="button" className="tool" onClick={onUndo} disabled={disabled || !canUndo}>
          <Icon name="undo" /> Undo
        </button>
        <button type="button" className="tool" onClick={onErase} disabled={disabled}>
          <Icon name="erase" /> Erase
        </button>
        <button type="button" className="tool" onClick={onHint} disabled={disabled || hintDisabled}>
          <Icon name="hint" /> Hint
        </button>
      </div>
    </div>
  );
}

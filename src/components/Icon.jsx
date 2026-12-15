// One small icon set, drawn on a 24px grid with the same stroke everywhere.
const PATHS = {
  plus: 'M12 5v14M5 12h14',
  camera: 'M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.5-2h5.6l1.5 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  erase: 'M20 20H8.5L4 15.5a1.6 1.6 0 0 1 0-2.2L13.3 4a1.6 1.6 0 0 1 2.2 0l4.5 4.5a1.6 1.6 0 0 1 0 2.2L10.5 20M8.5 9l6.5 6.5',
  hint: 'M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z',
  check: 'M5 12.5 10 17.5 19 7',
  pencil: 'M15.5 4.5l4 4L9 19H5v-4zM13.5 6.5l4 4',
  restart: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5',
};

export default function Icon({ name, size = 20 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

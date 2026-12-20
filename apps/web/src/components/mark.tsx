/** The ox-turn path: right, turn, left, turn, right. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 16" width={size} height={(size * 16) / 20} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M2 3h13a2.5 2.5 0 0 1 0 5H5a2.5 2.5 0 0 0 0 5h13" />
    </svg>
  );
}

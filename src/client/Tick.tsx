/** A box like on a paper list. The tick draws itself when the item is seen. */
export const Tick = ({ on }: { on: boolean }) => (
  <svg className={on ? "tick on" : "tick"} viewBox="0 0 32 32" aria-hidden="true">
    <rect x="2" y="2" width="28" height="28" rx="6" />
    <path d="M8 17l6 6 11-14" pathLength="1" />
  </svg>
);

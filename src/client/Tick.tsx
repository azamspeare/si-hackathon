/** A dashed circle that turns while the item is being checked, and becomes a tick when it was seen. */
export const Tick = ({ state = "" }: { state?: "" | "checking" | "on" }) => (
  <svg className={`tick ${state}`} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M7 12.5l3.5 3.5L17 8.5" pathLength="1" />
  </svg>
);

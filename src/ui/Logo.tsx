/** Relay mark: a red R whose leg curves into a line that keeps going; the dashes ahead get shorter and further apart
 *  toward the arrowhead. Relay is the solid line closing the gap before arrival. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Relay logo">
      <rect width="64" height="64" rx="16" fill="#0b2a4a" />
      <path d="M11.5 47V13h10a8.6 8.6 0 0 1 0 17.2H11.5 M20 30.2 L25.6 41.4 Q28.4 47 33 47" fill="none" stroke="#ef4444" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
      <g stroke="#fff" strokeLinecap="round">
        <path d="M40.6 47H42.4" strokeWidth="4.2" />
        <path d="M48.2 47H48.2" strokeWidth="4.2" />
        <path d="M54.2 47H54.2" strokeWidth="3" />
        <path d="M57 42.6 L60.6 46.2" strokeWidth="3.6" />
        <path d="M57 51.4 L60.6 47.8" strokeWidth="3.6" />
      </g>
    </svg>
  );
}

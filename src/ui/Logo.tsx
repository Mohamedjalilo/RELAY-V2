/** Relay mark: a bridge from the ambulance (blue) to the hospital (green), with a heartbeat crossing it. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Relay logo">
      <defs>
        <linearGradient id="relay-g" x1="0" x2="1"><stop offset="0" stopColor="#38bdf8" /><stop offset="1" stopColor="#4ade80" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="#0b2a4a" />
      <path d="M9 46 C 18 20, 46 20, 55 46" fill="none" stroke="url(#relay-g)" strokeWidth="5" strokeLinecap="round" />
      <circle cx="9" cy="46" r="5.5" fill="#38bdf8" />
      <circle cx="55" cy="46" r="5.5" fill="#4ade80" />
      <path d="M18 33 H25 L28.5 26 L33 42 L37 21 L40 33 H46" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

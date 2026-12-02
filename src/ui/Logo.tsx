export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Relay logo">
      <rect width="64" height="64" rx="14" fill="#0b2a4a" />
      <circle cx="14" cy="38" r="6" fill="#38bdf8" />
      <circle cx="50" cy="38" r="6" fill="#f8fafc" />
      <path d="M20 38 L27 38 L31 24 L36 50 L40 34 L44 38" fill="none" stroke="#f8fafc" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 32 Q32 8 50 32" fill="none" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

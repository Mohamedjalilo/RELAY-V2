// DEMO sign-in only. These codes are visible in the source, so this is NOT security. It exists so every handover
// carries the identity of the paramedic who reviewed and sent it (accountability), as in a real deployment.
export const DEMO_PARAMEDICS: Record<string, { pin: string; name: string }> = {
  EMS001: { pin: "2580", name: "Paramedic 1 (EMS001)" },
  EMS002: { pin: "1470", name: "Paramedic 2 (EMS002)" },
};
export function signIn(code: string, pin: string): { code: string; name: string } | null {
  const u = DEMO_PARAMEDICS[code.trim().toUpperCase()];
  return u && u.pin === pin.trim() ? { code: code.trim().toUpperCase(), name: u.name } : null;
}

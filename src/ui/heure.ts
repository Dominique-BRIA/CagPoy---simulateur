// Heure de Yaoundé (UTC+1), quel que soit le fuseau du navigateur.
export function heureYaounde(t: number | string, secondes = true): string {
  const ms = typeof t === "number" ? t : Date.parse(t);
  return new Date(ms + 3600e3).toLocaleTimeString("fr-FR", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", ...(secondes ? { second: "2-digit" } : {}) });
}

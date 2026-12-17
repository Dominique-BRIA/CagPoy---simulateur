// L'air de Yaoundé simulé : météo et particules selon l'heure (même modèle que simulateur/simuler.py).

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function hasard(graine: number) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number, sigma = 1) => {
  const u = Math.max(r(), 1e-9), w = r();
  return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
};
export { gauss };

export interface Air {
  temperature: number; humidite: number; pression: number; vent: number; pluie: boolean;
  poussiere: number; pollen: number;
}

/** Heure de Yaoundé (UTC+1) en heures décimales. */
export const heureLocale = (t: number) => ((new Date(t).getUTCHours() + 1) % 24) + new Date(t).getUTCMinutes() / 60;

export function air(t: number, lieu = 0): Air {
  const h = heureLocale(t);
  const jour = Math.floor((t + 3600e3) / 864e5);
  const rj = hasard(jour * 7919);
  const pluvieux = rj() < 0.45, debutAverse = 13 + rj() * 5, dureeAverse = 0.5 + rj() * 1.5;
  const pluie = pluvieux && h >= debutAverse && h < debutAverse + dureeAverse;
  const r = hasard(Math.floor(t / 60000) * 31 + lieu * 101);
  const temperature = 22 + 7 * Math.exp(-(((h - 14.5) / 4.5) ** 2)) - (pluie ? 2.5 : 0) + gauss(r, 0.4);
  const humidite = Math.min(99, 95 - 30 * Math.exp(-(((h - 14) / 4) ** 2)) + (pluie ? 10 : 0) + gauss(r, 2));
  const vent = Math.max(0, 1.2 + 1.5 * Math.exp(-(((h - 15) / 3) ** 2)) + gauss(r, 0.4));
  const lave = pluie ? 0.25 : 1;
  const sec = Math.max(0.2, (100 - humidite) / 40);
  const pollen = (60 * Math.exp(-(((h - 10) / 3) ** 2)) * sec + 30 * Math.exp(-(((h - 8) / 2.5) ** 2))) * lave;
  const poussiere = (8 + 10 * Math.exp(-(((h - 7.5) / 1.5) ** 2)) + 8 * Math.exp(-(((h - 18) / 2) ** 2))) * lave;
  return { temperature, humidite, pression: 935 + gauss(r, 0.6), vent, pluie, poussiere, pollen };
}

/** Milieu des 16 classes de taille de l'OPC-R2 (µm). */
const MILIEUX = [0.5, 0.9, 1.3, 1.7, 2.15, 2.7, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.2];

/** Comptes d'un histogramme OPC sur une fenêtre (volume = débit × durée). */
export function comptesOpc(a: Air, debitMlS: number, dureeS: number, r: () => number): number[] {
  const litres = (debitMlS * dureeS) / 1000;
  return MILIEUX.map(d => {
    const fines = (4000 * a.poussiere) / 10 / d ** 2.2;
    const humides = 1 + Math.max(0, a.humidite - 70) / 30;
    const pollen = a.pollen * (d >= 9 ? 0.5 : d >= 5 ? 0.1 : 0);
    const n = (fines * humides + pollen) * litres;
    return Math.max(0, Math.min(65535, Math.round(n + gauss(r, Math.sqrt(n + 1)))));
  });
}

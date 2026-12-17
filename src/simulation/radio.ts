// Liaison radio LoRa (EU868, 125 kHz) : affaiblissement, RSSI, SNR, facteur d'étalement, temps d'antenne.

/** Sensibilité du récepteur (dBm) et SNR minimal (dB) par facteur d'étalement, 125 kHz. */
export const SF = {
  7: { sensibilite: -123, snrMin: -7.5 }, 8: { sensibilite: -126, snrMin: -10 }, 9: { sensibilite: -129, snrMin: -12.5 },
  10: { sensibilite: -132, snrMin: -15 }, 11: { sensibilite: -134.5, snrMin: -17.5 }, 12: { sensibilite: -137, snrMin: -20 },
} as const;
export type FacteurEtalement = keyof typeof SF;

export const PUISSANCE_DBM = 14;           // maximum légal en EU868
const BRUIT_DBM = -117;                    // bruit thermique sur 125 kHz avec 6 dB de facteur de bruit

/**
 * Affaiblissement en ville (modèle log-distance, exposant 2,7), avec une part
 * aléatoire (masquage par les bâtiments, ± 4 dB environ).
 */
export function affaiblissement(distanceM: number, masquage: number): number {
  const d = Math.max(distanceM, 1);
  return 40 + 27 * Math.log10(d) + masquage;   // 40 dB à 1 m à 868 MHz, environ
}

export interface Reception { rssi: number; snr: number; recue: boolean; raison?: string }

export function recevoir(opts: {
  distanceM: number; masquage: number; sf: FacteurEtalement;
  antenneEmetteur: number; antenneRecepteur: number;   // gains (dBi), très négatifs sans antenne
}): Reception {
  const rssi = PUISSANCE_DBM + opts.antenneEmetteur + opts.antenneRecepteur - affaiblissement(opts.distanceM, opts.masquage);
  const snr = Math.round((rssi - BRUIT_DBM) * 10) / 10;
  const lim = SF[opts.sf];
  const r = Math.round(rssi);
  if (r < lim.sensibilite) return { rssi: r, snr, recue: false, raison: `signal trop faible (${r} dBm, il faut au moins ${lim.sensibilite} dBm en SF${opts.sf})` };
  if (snr < lim.snrMin) return { rssi: r, snr, recue: false, raison: `bruit trop fort (SNR ${snr} dB, minimum ${lim.snrMin} dB en SF${opts.sf})` };
  return { rssi: r, snr, recue: true };
}

/** Gain d'antenne selon ce qui est vissé sur la radio. */
export function gainAntenne(antenne: { frequence: string } | null): number {
  if (!antenne) return -45;                 // sans antenne : presque rien ne sort
  if (antenne.frequence !== "868 MHz") return -15;
  return 2;
}

/** Facteur d'étalement choisi par l'ADR de ChirpStack : marge de 10 dB au-dessus du SNR minimal. */
export function sfAdr(snr: number): FacteurEtalement {
  for (const sf of [7, 8, 9, 10, 11, 12] as FacteurEtalement[]) if (snr - SF[sf].snrMin >= 10) return sf;
  return 12;
}

/** Temps d'antenne LoRa (ms), formule de la fiche Semtech (CR 4/5, en-tête explicite, CRC). */
export function tempsAntenne(octetsPhy: number, sf: FacteurEtalement): number {
  const bw = 125e3, ts = 2 ** sf / bw;
  const de = sf >= 11 ? 1 : 0;
  const nPayload = 8 + Math.max(Math.ceil((8 * octetsPhy - 4 * sf + 28 + 16) / (4 * (sf - 2 * de))) * 5, 0);
  return Math.round(((8 + 4.25) * ts + nPayload * ts) * 1000);
}

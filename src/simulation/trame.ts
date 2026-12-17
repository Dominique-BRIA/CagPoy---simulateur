// Trame montante de 49 octets : même format que code/cagpoy-noeud/trame.h.

export const TRAME_TAILLE = 49;
export const DRAP = { OPC_MUET: 0x01, BATTERIE_FAIBLE: 0x02, BME_MUET: 0x04, REDEMARRAGE: 0x08, OPC_SIMULE: 0x10, OPC_CRC: 0x20 };

export interface Mesure {
  classes: number[]; duree_s: number; debit_ml_s: number; temperature: number; humidite: number;
  pression: number; vent_ms: number; pluie: number; batterie_mv: number; drapeaux: number;
}

const borne16 = (v: number) => (v < 0 ? 0 : v > 65535 ? 65535 : Math.floor(v + 0.5));

/** Encode exactement comme encoderTrame() du programme du nœud. */
export function encoderTrame(m: Mesure): number[] {
  const t = new Array<number>(TRAME_TAILLE).fill(0);
  const poser = (i: number, v: number) => { t[i] = (v >> 8) & 0xff; t[i + 1] = v & 0xff; };
  t[0] = 2;
  for (let k = 0; k < 16; k++) poser(1 + 2 * k, m.classes[k] & 0xffff);
  poser(33, borne16(m.duree_s * 100));
  poser(35, borne16(m.debit_ml_s * 100));
  poser(37, borne16((m.temperature + 40) * 100));
  poser(39, borne16(m.humidite * 100));
  poser(41, borne16((m.pression - 300) * 10));
  poser(43, borne16(m.vent_ms * 100));
  t[45] = m.pluie & 0xff;
  poser(46, m.batterie_mv & 0xffff);
  t[48] = m.drapeaux & 0xff;
  return t;
}

export const enHex = (o: number[]) => o.map(x => x.toString(16).padStart(2, "0").toUpperCase()).join("");
export const enBase64 = (o: number[]) => btoa(String.fromCharCode(...o));

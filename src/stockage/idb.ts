// Sauvegarde locale dans le navigateur (IndexedDB) : montages, réglages, exercices réussis.
import type { Montage } from "../simulation/types";

const BASE = "cagpoy-simulateur";
const MAGASINS = ["montages", "reglages", "progression"] as const;
type Magasin = typeof MAGASINS[number];

let ouverture: Promise<IDBDatabase> | null = null;
function ouvrir(): Promise<IDBDatabase> {
  ouverture ??= new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => { for (const m of MAGASINS) if (!r.result.objectStoreNames.contains(m)) r.result.createObjectStore(m); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  return ouverture;
}

async function faire<T>(magasin: Magasin, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await ouvrir();
  return new Promise((ok, ko) => {
    const r = f(db.transaction(magasin, mode).objectStore(magasin));
    r.onsuccess = () => ok(r.result as T);
    r.onerror = () => ko(r.error);
  });
}

export interface SauvegardeMontage {
  nom: string; montage: Montage; scenario?: string; enregistre: number;
  /** Serveurs dont la pile tournait : elle est relancée à la réouverture. */
  pilesLancees?: string[];
}

export const stockage = {
  ecrireMontage: (cle: string, s: SauvegardeMontage) => faire<IDBValidKey>("montages", "readwrite", m => m.put(s, cle)),
  lireMontage: (cle: string) => faire<SauvegardeMontage | undefined>("montages", "readonly", m => m.get(cle)),
  supprimerMontage: (cle: string) => faire<undefined>("montages", "readwrite", m => m.delete(cle)),
  async listerMontages(): Promise<{ cle: string; s: SauvegardeMontage }[]> {
    const cles = await faire<IDBValidKey[]>("montages", "readonly", m => m.getAllKeys());
    const valeurs = await faire<SauvegardeMontage[]>("montages", "readonly", m => m.getAll());
    return cles.map((c, i) => ({ cle: String(c), s: valeurs[i] })).filter(x => x.cle !== "courant");
  },
  lireReglage: <T>(cle: string) => faire<T | undefined>("reglages", "readonly", m => m.get(cle)),
  ecrireReglage: (cle: string, v: unknown) => faire<IDBValidKey>("reglages", "readwrite", m => m.put(v, cle)),
  marquerReussi: (scenario: string) => faire<IDBValidKey>("progression", "readwrite", m => m.put(Date.now(), scenario)),
  async reussis(): Promise<Record<string, number>> {
    const cles = await faire<IDBValidKey[]>("progression", "readonly", m => m.getAllKeys());
    const v = await faire<number[]>("progression", "readonly", m => m.getAll());
    return Object.fromEntries(cles.map((c, i) => [String(c), v[i]]));
  },
};

// État partagé de l'application : le simulateur, la sélection, les onglets.
import { createContext, useContext, useEffect, useReducer, useState } from "react";
import { Simulateur } from "../simulation/moteur";
import type { Scenario } from "../simulation/scenarios";

export type OngletDock = "evenements" | "serie" | "terminal" | "verification" | "tests" | "assistant";

export interface EtatApp {
  sim: Simulateur;
  scenario: Scenario | null;
  remplacer(sim: Simulateur, scenario: Scenario | null): void;
  selection: string | null;
  onglet: string | null;
  choisir(id: string | null, onglet?: string): void;
  setOnglet(o: string): void;
  dock: OngletDock;
  setDock(d: OngletDock): void;
  evenement: number | null;
  setEvenement(id: number | null): void;
  theme: "clair" | "sombre";
  setTheme(t: "clair" | "sombre"): void;
  /** Plan agrandi : palette, panneau et dock masqués. */
  plein: boolean;
  setPlein(p: boolean): void;
  /** Palette réduite à ses icônes. */
  replie: boolean;
  setReplie(r: boolean): void;
  /** Sur téléphone : palette ouverte par-dessus le plan. */
  tiroir: boolean;
  setTiroir(t: boolean): void;
}

export const Contexte = createContext<EtatApp | null>(null);

export function useApp(): EtatApp {
  const c = useContext(Contexte);
  if (!c) throw new Error("Contexte absent");
  return c;
}

/** Relit le simulateur à chaque changement (le moteur prévient ses abonnés). */
export function useSim(): Simulateur {
  const { sim } = useApp();
  const [, relire] = useReducer((x: number) => x + 1, 0);
  useEffect(() => sim.abonner(relire), [sim]);
  return sim;
}

/** Valeur mémorisée dans le navigateur (préférences d'affichage). */
export function useLocal<T>(cle: string, defaut: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const x = localStorage.getItem(cle); return x ? JSON.parse(x) : defaut; } catch { return defaut; } });
  useEffect(() => { try { localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage indisponible */ } }, [cle, v]);
  return [v, setV];
}

/** Vrai tant que la fenêtre répond à la requête média (ex. « (max-width: 760px) »). */
export function useMedia(requete: string): boolean {
  const [ok, setOk] = useState(() => window.matchMedia?.(requete).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia(requete);
    const f = () => setOk(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [requete]);
  return ok;
}

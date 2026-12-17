// Types du simulateur CagPoY.
import type { ValeurConfig } from "../projet/projet";

export type TypeEquipement =
  | "heltec" | "opc" | "bme" | "anemo" | "pluie" | "batterie" | "mt3608" | "inter" | "antenne"
  | "passerelle" | "routeur" | "serveur" | "pcprog" | "poste";

export type RoleBroche = "gnd" | "alim3v3" | "alim5v" | "bat_in" | "gpio" | "rf" | "usb" | "alim_in" | "signal" | "puissance";

export interface Broche { id: string; role: RoleBroche; numero?: number }

/** Bout de câble : une broche d'un équipement. */
export interface Bout { eq: string; br: string }
export interface Cable { id: string; a: Bout; b: Bout }

export interface ProfilChirpStack {
  nom: string; region: string; mac: string; rp: string; otaa: boolean; intervalle: number; codec: string;
}
export interface AppareilChirpStack {
  nom: string; devEui: string; joinEui: string; profil: string; appKey: string; file: { commande: string; minutes?: number }[];
}
export interface ConfigChirpStack {
  motDePasseChange: boolean; secretChange: boolean;
  passerelles: { nom: string; eui: string }[];
  profils: ProfilChirpStack[];
  applications: { nom: string; id: string; appareils: AppareilChirpStack[] }[];
}

/** Programme téléversé dans la carte : copie figée de config.h au moment du téléversement. */
export interface Flash { config: Record<string, ValeurConfig>; carte: string; le: number }

export interface Equipement {
  id: string;
  type: TypeEquipement;
  nom: string;
  x: number; y: number;
  // Réglages visibles et modifiables par l'utilisateur.
  config: Record<string, any>;
  // Propriétés physiques réelles, qu'on ne découvre qu'en mesurant (polarité, tension d'usine…).
  cache: Record<string, any>;
  /** Raison du dommage si le composant est détruit. */
  endommage: string | null;
}

/** Conditions de l'air : automatiques (cycle de la journée) ou réglées à la main. */
export interface Environnement {
  mode: "auto" | "manuel";
  temperature: number; humidite: number; vent: number; pluie: boolean;
  /** Pollen (grains/m³) et poussière (indice, 10 = ordinaire) avant l'effet de la pluie. */
  pollen: number; poussiere: number;
}

export interface Montage {
  version: 1;
  nom: string;
  /** Mètres représentés par un pixel du plan (distances radio). */
  echelle: number;
  equipements: Equipement[];
  cables: Cable[];
  /** Conditions de l'air ; absent = automatique. */
  environnement?: Environnement;
  /** Scénario ou exercice d'origine, s'il y en a un. */
  scenario?: string;
  cree: number;
  modifie: number;
}

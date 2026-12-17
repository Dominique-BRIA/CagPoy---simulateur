// Accès typé au vrai code du projet CagPoY (importé par scripts/importer-projet.mjs).
import brut from "./genere.json";

export type ValeurConfig = number | string | number[];
export interface ClasseTaille { indice: number; min: number; max: number; categorie: string }

export const PROJET = brut as unknown as {
  codecSource: string;
  fonctionsNodeRed: Record<string, string>;
  sujetMqtt: string;
  config: Record<string, ValeurConfig>;
  classes: ClasseTaille[];
  grafana: {
    titre: string; rafraichissement: string; periode: { from: string; to: string };
    variables: { nom: string; requete: string }[];
    panneaux: { titre: string; type: string; format: string; sql: string }[];
  };
};

/** Réglages de config.h tels qu'ils sont dans le vrai fichier. */
export function configParDefaut(): Record<string, ValeurConfig> {
  return structuredClone(PROJET.config);
}

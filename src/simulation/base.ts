// Base CagPoY simulée : mêmes tables et vues que chirpstack/cagpoy/initdb/01-schema.sql.
import { PROJET } from "../projet/projet";

export interface LigneNoeud { dev_eui: string; nom: string; lieu: string | null; latitude: number | null; longitude: number | null }
export interface LigneMesure {
  id: number; horodatage: string; dev_eui: string; comptages: number[] | null; concentrations: number[] | null;
  duree_s: number | null; debit_ml_s: number | null; temperature: number | null; humidite: number | null;
  pression: number | null; vent_ms: number | null; pluie: number | null; batterie_v: number | null;
  drapeaux: number | null; rssi: number | null; snr: number | null; compteur_trame: number | null;
}
export interface LigneAnomalie { id: number; horodatage: string; dev_eui: string | null; type: string; detail: string }

export class Base {
  noeuds: LigneNoeud[] = [];
  mesures: LigneMesure[] = [];
  anomalies: LigneAnomalie[] = [];
  private seq = { mesure: 0, anomalie: 0 };

  /** INSERT de Node-RED « enregistrer la mesure » (avec ses 18 paramètres, dans l'ordre). */
  insererMesure(p: any[]): { id: number } | null {
    const [eui, nom, horodatage] = p;
    const n = this.noeuds.find(x => x.dev_eui === eui);
    if (n) n.nom = nom; else this.noeuds.push({ dev_eui: eui, nom, lieu: null, latitude: null, longitude: null });
    if (this.mesures.some(x => x.dev_eui === eui && x.horodatage === horodatage)) return null;   // ON CONFLICT DO NOTHING
    const id = ++this.seq.mesure;
    this.mesures.push({ id, horodatage, dev_eui: eui, comptages: p[3], concentrations: p[4], duree_s: p[5], debit_ml_s: p[6],
      temperature: p[7], humidite: p[8], pression: p[9], vent_ms: p[10], pluie: p[11], batterie_v: p[12], drapeaux: p[13],
      rssi: p[14], snr: p[15], compteur_trame: p[16] });
    return { id };
  }

  insererAnomalie(p: any[], horodatage: string) {
    this.anomalies.push({ id: ++this.seq.anomalie, horodatage, dev_eui: p[0], type: p[1], detail: p[2] });
  }

  /** Vue v_etat_noeuds. */
  etatNoeuds(maintenant: number) {
    return this.noeuds.map(n => {
      const ms = this.mesures.filter(m => m.dev_eui === n.dev_eui);
      const d = ms[ms.length - 1];
      const minutes = d ? Math.round((maintenant - Date.parse(d.horodatage)) / 60000) : null;
      const recentes = ms.filter(m => Date.parse(m.horodatage) > maintenant - 864e5).length;
      const etat = !d ? "jamais vu" : minutes! > 45 ? "silencieux" : (d.batterie_v ?? 9) < 3.4 ? "batterie faible" : "en service";
      return { ...n, derniere_mesure: d?.horodatage ?? null, minutes_depuis: minutes, batterie_v: d?.batterie_v ?? null,
               rssi: d?.rssi ?? null, snr: d?.snr ?? null, mesures_24h: recentes, etat };
    });
  }

  /** Bloc « noter les nœuds silencieux » (toutes les 5 min), même règle que la requête SQL. */
  noterSilences(maintenant: number, horodatage: string) {
    for (const e of this.etatNoeuds(maintenant)) {
      if (e.etat !== "silencieux") continue;
      const deja = this.anomalies.some(a => a.dev_eui === e.dev_eui && a.type === "silence" && a.horodatage > e.derniere_mesure!);
      if (!deja) this.insererAnomalie([e.dev_eui, "silence", `${e.nom} : aucune trame depuis ${e.minutes_depuis} min`], horodatage);
    }
  }

  /** Vue v_categories : concentrations additionnées par catégorie de taille. */
  categories(m: LigneMesure): Record<string, number> {
    const r: Record<string, number> = {};
    (m.concentrations ?? []).forEach((c, i) => {
      const cat = PROJET.classes[i]?.categorie ?? "?";
      r[cat] = (r[cat] ?? 0) + c;
    });
    return r;
  }
}

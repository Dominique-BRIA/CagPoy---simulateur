// Analyse électrique du montage : quelles broches sont reliées, à quelle tension, quels dégâts.
import { tensionMt3608 } from "./catalogue";
import type { Equipement, Montage } from "./types";

export const cle = (eq: string, br: string) => `${eq}:${br}`;

export interface Dommage { eq: string; raison: string }

export interface AnalyseElectrique {
  /** Identifiant du groupe de broches reliées (« nœud électrique ») d'une broche. */
  net(eq: string, br: string): string;
  /** Tension d'une broche par rapport à la masse de la batterie (undefined = flottante). */
  tension(eq: string, br: string): number | undefined;
  relie(a: [string, string], b: [string, string]): boolean;
  /** La carte est-elle alimentée (batterie dans le bon sens, ou USB) ? */
  heltecAlimentee(id: string): boolean;
  /** La broche de masse de l'équipement est-elle reliée à la masse de la carte ? */
  masseCommune(eq: Equipement, brocheMasse: string, heltecId: string): boolean;
  dommages: Dommage[];
  remarques: string[];
}

export interface EntreesElectriques {
  /** Broches GPIO mises à l'état haut par le programme en ce moment (« heltecId:GPIO47 »). */
  gpioHaut?: Set<string>;
  /** Cartes alimentées par l'USB du poste de programmation. */
  usb?: Set<string>;
}

export function analyser(m: Montage, entrees: EntreesElectriques = {}): AnalyseElectrique {
  const parent = new Map<string, string>();
  const trouver = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    const p = parent.get(x)!;
    if (p === x) return x;
    const r = trouver(p);
    parent.set(x, r);
    return r;
  };
  const unir = (a: string, b: string) => { const ra = trouver(a), rb = trouver(b); if (ra !== rb) parent.set(ra, rb); };

  for (const c of m.cables) unir(cle(c.a.eq, c.a.br), cle(c.b.eq, c.b.br));
  // Liaisons internes aux modules.
  for (const e of m.equipements) {
    if (e.type === "heltec") unir(cle(e.id, "GND"), cle(e.id, "BAT-"));
    if (e.type === "mt3608") unir(cle(e.id, "IN-"), cle(e.id, "OUT-"));
  }

  const tensions = new Map<string, number[]>();      // net -> tensions imposées
  const ajouter = (eq: string, br: string, v: number) => {
    const n = trouver(cle(eq, br));
    (tensions.get(n) ?? tensions.set(n, []).get(n)!).push(v);
  };
  const dommages: Dommage[] = [];
  const remarques: string[] = [];
  const casser = (eq: Equipement, raison: string) => { if (!eq.endommage && !dommages.some(d => d.eq === eq.id)) dommages.push({ eq: eq.id, raison }); };

  // 1. La batterie fixe la masse (borne négative réelle) et le +.
  const batteries = m.equipements.filter(e => e.type === "batterie" && !e.endommage);
  let masse: string | null = null;
  for (const b of batteries) {
    const inverse = (b.cache.polarite === "inversée") !== Boolean(b.config.connecteurRetourne);
    const plus = inverse ? "-" : "+", moins = inverse ? "+" : "-";
    const v = Math.round((3.0 + 1.2 * b.cache.charge) * 100) / 100;
    if (trouver(cle(b.id, plus)) === trouver(cle(b.id, moins))) {
      casser(b, "Court-circuit : le + et le − de la batterie sont reliés. Risque d'échauffement et d'incendie.");
      continue;
    }
    masse = masse ?? trouver(cle(b.id, moins));
    tensions.set(trouver(cle(b.id, moins)), [0]);
    ajouter(b.id, plus, v);
  }
  const v = (eq: string, br: string): number | undefined => {
    const n = trouver(cle(eq, br));
    if (n === masse) return 0;
    const t = tensions.get(n);
    return t && t.length ? Math.max(...t) : undefined;
  };
  const surMasse = (eq: string, br: string) => masse !== null && trouver(cle(eq, br)) === masse;

  // 2. Cartes Heltec : alimentation par la batterie (connecteur JST) ou par l'USB.
  const alimentees = new Set<string>();
  for (const h of m.equipements.filter(e => e.type === "heltec")) {
    const vbat = v(h.id, "BAT+");
    if (entrees.usb?.has(h.id)) alimentees.add(h.id);
    if (vbat !== undefined && vbat > 2.5 && surMasse(h.id, "GND")) alimentees.add(h.id);
    // Inversion de polarité : le − de la batterie arrive sur BAT+.
    if (masse !== null && trouver(cle(h.id, "BAT+")) === masse && (v(h.id, "GND") ?? 0) > 2.5)
      casser(h, "Inversion de polarité : la batterie est branchée à l'envers sur le connecteur de la carte.");
  }

  // 3. MT3608 : sortie réglée par le potentiomètre si l'entrée est alimentée dans le bon sens.
  for (const mt of m.equipements.filter(e => e.type === "mt3608" && !e.endommage)) {
    const vin = v(mt.id, "IN+");
    if (vin !== undefined && vin > 2.0 && surMasse(mt.id, "IN-")) ajouter(mt.id, "OUT+", tensionMt3608(mt.config.potentiometre));
    else if (masse !== null && trouver(cle(mt.id, "IN+")) === masse && (v(mt.id, "IN-") ?? 0) > 2)
      casser(mt, "Entrée du MT3608 branchée à l'envers.");
  }

  // 4. Sorties 3,3 V et 5 V des cartes alimentées ; GPIO à l'état haut.
  for (const id of alimentees) {
    const h = m.equipements.find(e => e.id === id)!;
    if (h.endommage) continue;
    ajouter(id, "3V3", 3.3);
    if (entrees.usb?.has(id)) ajouter(id, "5V", 5.0);
  }
  for (const k of entrees.gpioHaut ?? []) {
    const [eq, br] = k.split(":");
    if (alimentees.has(eq)) ajouter(eq, br, 3.3);
  }

  // 5. Interrupteur 5 V : OUT = IN quand CMD est à l'état haut et la masse reliée.
  for (const it of m.equipements.filter(e => e.type === "inter" && !e.endommage)) {
    const vin = v(it.id, "IN"), cmd = v(it.id, "CMD");
    if (vin === undefined || !surMasse(it.id, "GND")) continue;
    if (cmd !== undefined && cmd > 2.0) ajouter(it.id, "OUT", vin);
    else if (!it.config.resistanceGrille) {
      ajouter(it.id, "OUT", Math.round(vin * 0.6 * 100) / 100);
      remarques.push(`${it.nom} : sans résistance de 100 kΩ, la grille flotte et l'OPC reste à moitié alimenté.`);
    }
  }

  // 6. Dégâts par surtension.
  for (const e of m.equipements) {
    if (e.endommage) continue;
    if (e.type === "opc") { const t = v(e.id, "VCC"); if (t !== undefined && t > 5.5) casser(e, `Surtension : ${t.toFixed(1)} V sur l'alimentation (5,5 V au plus). Le MT3608 n'était sans doute pas réglé à 5 V.`); }
    if (e.type === "bme") { const t = v(e.id, "VCC"); if (t !== undefined && t > 3.6) casser(e, `Surtension : ${t.toFixed(1)} V sur un module 3,3 V (3,6 V au plus).`); }
    if (e.type === "pluie") { const t = v(e.id, "VCC"); if (t !== undefined && t > 5.5) casser(e, `Surtension : ${t.toFixed(1)} V.`); }
    if (e.type === "heltec") {
      for (const br of ["3V3", ...Array.from({ length: 49 }, (_, i) => "GPIO" + i)]) {
        const t = v(e.id, br);
        if (t !== undefined && t > 3.6) { casser(e, `${t.toFixed(1)} V sur la broche ${br} : les broches de la carte supportent 3,3 V au plus.`); break; }
      }
    }
  }

  return {
    net: (eq, br) => trouver(cle(eq, br)),
    tension: v,
    relie: (a, b) => trouver(cle(...a)) === trouver(cle(...b)),
    heltecAlimentee: id => alimentees.has(id) && !m.equipements.find(e => e.id === id)?.endommage,
    masseCommune: (eq, brocheMasse, heltecId) => trouver(cle(eq.id, brocheMasse)) === trouver(cle(heltecId, "GND")),
    dommages, remarques,
  };
}

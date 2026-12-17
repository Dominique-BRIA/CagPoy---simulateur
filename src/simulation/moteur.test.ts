// Le moteur reproduit-il le vrai projet ? Chaque scénario doit produire ce qui se passerait en vrai.
import { describe, expect, it } from "vitest";
import { Simulateur } from "./moteur";
import { SCENARIOS } from "./scenarios";

function lancer(id: string, minutes = 40) {
  const sc = SCENARIOS.find(s => s.id === id)!;
  const s = new Simulateur(sc.creer());
  sc.apres?.(s);
  s.avancer(minutes * 60e3);
  return { s, sc };
}
const serie = (s: Simulateur) => [...s.serie.values()].flat().join("\n");

describe("projet fonctionnel", () => {
  it("les mesures arrivent dans la base, décodées par le vrai codec et traitées par les vrais blocs Node-RED", () => {
    const { s } = lancer("fonctionnel");
    expect(s.base.mesures.length).toBeGreaterThanOrEqual(2);
    const m = s.base.mesures[0];
    expect(m.concentrations).toHaveLength(16);
    expect(m.temperature).toBeGreaterThan(15);
    expect((m.drapeaux ?? 0) & 0x01).toBe(0);           // OPC qui répond
    expect(serie(s)).toMatch(/Mesure : T=\d+\.\d HR=\d+ P=\d+/);
    expect(serie(s)).toMatch(/Sommeil \d+ s/);
    expect(s.journal.some(e => e.protocole === "SQL" && e.statut === "ok")).toBe(true);
  });
});

describe("exercices : chaque panne produit le symptôme du vrai projet", () => {
  it("AppKey différente : « Adhésion refusée (-1116) » et MIC invalide", () => {
    const { s } = lancer("ex-cle");
    expect(serie(s)).toContain("Adhésion refusée (-1116)");
    expect(s.base.mesures).toHaveLength(0);
    expect(s.journal.some(e => /MIC invalide/.test(e.raison ?? ""))).toBe(true);
  });
  it("codec absent : la trame arrive dans ChirpStack, Node-RED la rejette comme « trame invalide »", () => {
    const { s } = lancer("ex-codec");
    expect(s.base.mesures).toHaveLength(0);
    expect(s.base.anomalies.some(a => a.type === "trame invalide")).toBe(true);
  });
  it("SDA et SCL inversés : drapeau BME muet (0x04)", () => {
    const { s } = lancer("ex-bme");
    expect(s.base.mesures.length).toBeGreaterThan(0);
    expect(s.base.mesures.every(m => ((m.drapeaux ?? 0) & 0x04) === 0x04)).toBe(true);
  });
  it("pare-feu fermé : la passerelle n'atteint pas le serveur", () => {
    const { s } = lancer("ex-parefeu");
    expect(s.base.mesures).toHaveLength(0);
    expect(s.journal.some(e => /pare-feu/.test(e.raison ?? ""))).toBe(true);
  });
  it("profil en LoRaWAN 1.1.0 : MIC invalide", () => {
    const { s } = lancer("ex-version");
    expect(s.journal.some(e => /1\.1\.0/.test(e.raison ?? ""))).toBe(true);
  });
  it("serveur en DHCP : son adresse n'est plus celle que vise la passerelle", () => {
    const { s } = lancer("ex-ip");
    expect(s.base.mesures).toHaveLength(0);
    expect(s.journal.some(e => /aucun appareil ne répond à l'adresse/.test(e.raison ?? ""))).toBe(true);
  });
});

describe("électricité", () => {
  it("MT3608 resté à 12 V : l'OPC grille à la première mesure, après branchement de la batterie", () => {
    const sc = SCENARIOS.find(x => x.id === "ex-mt3608")!;
    const s = new Simulateur(sc.creer());
    sc.apres?.(s);
    const bat = s.montage.equipements.find(e => e.type === "batterie")!;
    const h = s.montage.equipements.find(e => e.type === "heltec")!;
    const mt = s.montage.equipements.find(e => e.type === "mt3608")!;
    bat.cache.polarite = "normale";                       // polarité correcte : seule la surtension reste
    s.montage.cables.push({ id: "x1", a: { eq: bat.id, br: "+" }, b: { eq: h.id, br: "BAT+" } }, { id: "x2", a: { eq: bat.id, br: "-" }, b: { eq: h.id, br: "BAT-" } },
      { id: "x3", a: { eq: bat.id, br: "+" }, b: { eq: mt.id, br: "IN+" } }, { id: "x4", a: { eq: bat.id, br: "-" }, b: { eq: mt.id, br: "IN-" } });
    s.modifie();
    s.televerser(h.id);
    s.avancer(5 * 60e3);
    const opc = s.montage.equipements.find(e => e.type === "opc")!;
    expect(opc.endommage).toMatch(/Surtension/);
  });
  it("batterie au connecteur inversé : la carte est détruite à la mise sous tension", () => {
    const sc = SCENARIOS.find(x => x.id === "ex-mt3608")!;
    const s = new Simulateur(sc.creer());
    const bat = s.montage.equipements.find(e => e.type === "batterie")!;
    const h = s.montage.equipements.find(e => e.type === "heltec")!;
    bat.cache.polarite = "inversée";
    s.montage.cables.push({ id: "x1", a: { eq: bat.id, br: "+" }, b: { eq: h.id, br: "BAT+" } }, { id: "x2", a: { eq: bat.id, br: "-" }, b: { eq: h.id, br: "BAT-" } });
    s.modifie();
    expect(h.endommage).toMatch(/polarité/);
  });
  it("multimètre : révèle la polarité et la tension du MT3608", () => {
    const sc = SCENARIOS.find(x => x.id === "ex-mt3608")!;
    const s = new Simulateur(sc.creer());
    const bat = s.montage.equipements.find(e => e.type === "batterie")!;
    const mt = s.montage.equipements.find(e => e.type === "mt3608")!;
    bat.cache.polarite = "inversée";
    expect(s.mesurer(bat.id, "+")).toMatch(/INVERSÉ/);
    // Après avoir retourné le connecteur, on alimente le MT3608 et on mesure sa sortie d'usine.
    bat.config.connecteurRetourne = true;
    s.montage.cables.push({ id: "x3", a: { eq: bat.id, br: "+" }, b: { eq: mt.id, br: "IN+" } }, { id: "x4", a: { eq: bat.id, br: "-" }, b: { eq: mt.id, br: "IN-" } });
    s.modifie();
    expect(mt.endommage).toBeNull();
    expect(s.mesurer(mt.id, "OUT+")).toMatch(/12,00 V/);
  });
});

describe("programmation", () => {
  it("RadioLib absente : erreur de compilation de l'outil Arduino", () => {
    const sc = SCENARIOS.find(x => x.id === "fonctionnel")!;
    const s = new Simulateur(sc.creer());
    const pc = s.montage.equipements.find(e => e.type === "pcprog")!;
    const h = s.montage.equipements.find(e => e.type === "heltec")!;
    pc.config.radiolib = "";
    const r = s.televerser(h.id);
    expect(r.ok).toBe(false);
    expect(r.journal.join("\n")).toContain("RadioLib.h: No such file or directory");
  });
  it("mode diagnostic : le menu et la lecture du BME280", () => {
    const sc = SCENARIOS.find(x => x.id === "fonctionnel")!;
    const s = new Simulateur(sc.creer());
    const h = s.montage.equipements.find(e => e.type === "heltec")!;
    h.config.source.MODE_DIAGNOSTIC = 1;
    s.televerser(h.id);
    s.avancer(5000);
    s.toucheDiagnostic(h.id, "b");
    expect(serie(s)).toContain("=== CagPoY : diagnostic du nœud ===");
    expect(serie(s)).toMatch(/BME280 : \d+\.\d+ °C/);
  });
});

import { verifier } from "./regles";
describe("vérificateur de règles", () => {
  it("projet fonctionnel : aucune erreur", () => {
    const { s } = lancer("fonctionnel", 30);
    const erreurs = verifier(s).filter(r => r.statut === "erreur");
    expect(erreurs.map(e => `${e.titre} : ${e.message}`)).toEqual([]);
  });
  it("chaque exercice est repéré par la bonne règle", () => {
    const attendu: Record<string, string> = { "ex-cle": "cs-cle", "ex-codec": "cs-codec", "ex-bme": "n-bme", "ex-parefeu": "srv-parefeu-gw", "ex-version": "cs-profil", "ex-mt3608": "n-mt3608" };
    for (const [ex, regle] of Object.entries(attendu)) {
      const { s } = lancer(ex, 1);
      const r = verifier(s).find(x => x.id === regle)!;
      expect(r.statut, `${ex} → ${regle}`).toBe("erreur");
    }
  });
});

import { testsIntegration, testsLogiciels, testsMateriel } from "./tests";
describe("tests du guide dans le simulateur", () => {
  it("les 14 tests unitaires du logiciel passent sur le vrai code du projet", () => {
    const r = testsLogiciels();
    expect(r).toHaveLength(14);
    expect(r.filter(x => !x.ok).map(x => x.titre + " " + x.detail)).toEqual([]);
  });
  it("tests d'intégration : tout réussit sur le projet fonctionnel, et la trame d'essai est effacée", () => {
    const { s } = lancer("fonctionnel", 2);
    const { resultats, lignes } = testsIntegration(s);
    expect(resultats.filter(x => !x.ok).map(x => x.titre)).toEqual([]);
    expect(lignes.at(-1)).toMatch(/Bilan : 7 tests réussis sur 7/);
    expect(s.base.noeuds.some(n => n.dev_eui === "70b3d57ed00000ff")).toBe(false);
  });
  it("tests matériel en mode diagnostic : un montage correct est tout vert", () => {
    const sc = SCENARIOS.find(x => x.id === "fonctionnel")!;
    const s = new Simulateur(sc.creer());
    const h = s.montage.equipements.find(e => e.type === "heltec")!;
    h.config.source.MODE_DIAGNOSTIC = 1;
    s.televerser(h.id);
    s.avancer(5000);
    const r = testsMateriel(s, h.id);
    expect(r.filter(x => !x.ok).map(x => `${x.id} ${x.titre} : ${x.detail}`)).toEqual([]);
  });
});

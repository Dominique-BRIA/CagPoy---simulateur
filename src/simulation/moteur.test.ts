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

import { executer, invite, suite } from "./terminal";
describe("environnement réglé à la main", () => {
  it("une averse : le capteur de pluie passe à 100 dans les mesures", () => {
    const sc = SCENARIOS.find(x => x.id === "fonctionnel")!;
    const s = new Simulateur(sc.creer());
    s.montage.environnement = { mode: "manuel", temperature: 22, humidite: 97, vent: 3, pluie: true, pollen: 60, poussiere: 10 };
    sc.apres?.(s);
    s.avancer(35 * 60e3);
    expect(s.base.mesures.length).toBeGreaterThan(0);
    expect(s.base.mesures.every(m => m.pluie === 100)).toBe(true);
    expect(Math.abs((s.base.mesures[0].temperature ?? 0) - 22)).toBeLessThan(2);
    expect(s.air().pollen).toBeCloseTo(15, 5);            // la pluie lave l'air
  });
});

describe("terminal", () => {
  const { s } = lancer("fonctionnel", 30);
  const srv = s.montage.equipements.find(e => e.type === "serveur")!;
  it("docker ps liste les 9 conteneurs de la pile", () => {
    expect(executer(s, srv.id, "docker ps").lignes.filter(l => l.includes("chirpstack-"))).toHaveLength(9);
  });
  it("psql compte les mesures et met à jour la position d'un nœud", () => {
    const n = executer(s, srv.id, 'docker exec chirpstack-cagpoy-db-1 psql -U cagpoy -d cagpoy -c "SELECT count(*) FROM mesures"').lignes;
    expect(n[2].trim()).toBe(String(s.base.mesures.length));
    const u = executer(s, srv.id, `docker exec chirpstack-cagpoy-db-1 psql -U cagpoy -d cagpoy -c "UPDATE noeuds SET lieu = 'ENSP', latitude = 3.8625, longitude = 11.5003 WHERE nom = 'cagpoy-ensp'"`).lignes;
    expect(u).toEqual(["UPDATE 1"]);
    expect(s.base.noeuds[0].latitude).toBe(3.8625);
  });
  it("netsh ouvre le port du pare-feu ; ipconfig donne l'adresse", () => {
    srv.config.pareFeu["1700/udp"] = false;
    expect(executer(s, srv.id, 'netsh advfirewall firewall add rule name="CagPoY" dir=in action=allow protocol=UDP localport=1700').lignes[0]).toBe("Ok.");
    expect(srv.config.pareFeu["1700/udp"]).toBe(true);
    expect(executer(s, srv.id, "ipconfig").lignes.join("\n")).toContain("192.168.1.10");
  });
  it("mosquitto_sub attend puis affiche la prochaine trame", () => {
    const r = executer(s, srv.id, 'docker exec chirpstack-mosquitto-1 mosquitto_sub -t "application/#" -v -C 1');
    expect(r.attente).toBeDefined();
    s.avancer(16 * 60e3);
    const x = suite(s, srv.id, r.attente!);
    expect(x.fini).toBe(true);
    expect(x.lignes[0]).toMatch(/^application\/.+\/event\/up /);
  });
  it("service Docker arrêté : message de Linux, puis systemctl le démarre", () => {
    srv.config.serviceDocker = false;
    expect(executer(s, srv.id, "docker ps").lignes[0]).toContain("unix:///var/run/docker.sock");
    executer(s, srv.id, "sudo systemctl enable --now docker");
    expect(srv.config.serviceDocker).toBe(true);
  });
  it("commandes Linux d'abord : invite, ip a, ping -c, ufw, inconnue", () => {
    expect(invite(srv)).toBe("labo@serveur-labo:~/iot-cagpoy$");
    expect(executer(s, srv.id, "ip a").lignes.join("\n")).toContain("inet 192.168.1.10/24");
    expect(executer(s, srv.id, "hostname -I").lignes[0]).toBe("192.168.1.10");
    const p = executer(s, srv.id, "ping -c 2 192.168.1.1").lignes;
    expect(p.at(-1)).toBe("2 packets transmitted, 2 received, 0% packet loss");
    srv.config.pareFeu["3000/tcp"] = false;
    expect(executer(s, srv.id, "ufw allow 3000/tcp").lignes[0]).toContain("root");
    expect(executer(s, srv.id, "sudo ufw allow 3000/tcp").lignes[0]).toBe("Rule added");
    expect(srv.config.pareFeu["3000/tcp"]).toBe(true);
    expect(executer(s, srv.id, "sudo ufw status").lignes.join("\n")).toContain("3000/tcp");
    expect(executer(s, srv.id, "frobnique").lignes[0]).toBe("frobnique : commande introuvable");
    expect(executer(s, srv.id, "sudo docker ps").lignes.length).toBeGreaterThan(5);
  });
});

import { chaine } from "./aide";
describe("assistant", () => {
  it("la trame d'essai des tests d'intégration ne casse pas la chaîne du nœud", () => {
    const sc = SCENARIOS.find(x => x.id === "fonctionnel")!;
    const s = new Simulateur(sc.creer()); sc.apres?.(s);
    s.avancer(20 * 60e3);
    testsIntegration(s);
    const maillon = chaine(s).find(m => m.nom.startsWith("Node-RED"))!;
    expect(maillon.etat).toBe("ok");
  });
});

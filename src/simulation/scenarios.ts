// Scénarios de départ et exercices de dépannage (comme les activités de Packet Tracer).
import { PROJET } from "../projet/projet";
import { aleatoireHex, creerEquipement } from "./catalogue";
import type { Simulateur } from "./moteur";
import type { Cable, Equipement, Montage, TypeEquipement } from "./types";

export interface Scenario {
  id: string; titre: string; resume: string; categorie: "depart" | "exercice";
  /** Consigne affichée à l'élève (exercices). */
  consigne?: string;
  creer: () => Montage;
  /** Actions à faire une fois le simulateur créé (lancer la pile, téléverser…). */
  apres?: (s: Simulateur) => void;
  /** L'exercice est-il réussi ? */
  reussi?: (s: Simulateur) => boolean;
}

const nouveau = (nom: string): Montage => ({ version: 1, nom, echelle: 1, equipements: [], cables: [], cree: Date.now(), modifie: Date.now() });

/** Équipements posés à leur place, dans l'état où ils sortent de la boîte. */
function poser(m: Montage) {
  const e = (type: TypeEquipement, x: number, y: number, nom?: string) => { const q = creerEquipement(type, x, y, nom); m.equipements.push(q); return q; };
  return {
    heltec: e("heltec", 300, 360, "Nœud cagpoy-ensp"),
    opc: e("opc", 110, 220), bme: e("bme", 110, 360), anemo: e("anemo", 110, 480), pluie: e("pluie", 110, 600),
    batterie: e("batterie", 470, 560), mt3608: e("mt3608", 470, 430), inter: e("inter", 470, 280),
    antN: e("antenne", 300, 180, "Antenne du nœud"),
    passerelle: e("passerelle", 950, 250), antP: e("antenne", 950, 110, "Antenne de la passerelle"),
    routeur: e("routeur", 1150, 380), serveur: e("serveur", 1150, 560), poste: e("poste", 950, 560, "Poste utilisateur"),
    pcprog: e("pcprog", 300, 600),
  };
}

let nc = 0;
const cable = (a: Equipement, ba: string, b: Equipement, bb: string): Cable => ({ id: `c${++nc}-${Date.now().toString(36)}`, a: { eq: a.id, br: ba }, b: { eq: b.id, br: bb } });

/** Montage complet et correct, réglé comme dans le guide de montage. */
function fonctionnel(nom = "Projet fonctionnel"): { m: Montage; q: ReturnType<typeof poser> } {
  const m = nouveau(nom);
  const q = poser(m);
  const { heltec: h, opc, bme, anemo, pluie, batterie: bat, mt3608: mt, inter, antN, antP, passerelle: gw, serveur: srv, pcprog: pc, poste } = q;
  m.cables.push(
    cable(opc, "VCC", inter, "OUT"), cable(opc, "GND", h, "GND"), cable(opc, "SCK", h, "GPIO4"), cable(opc, "SDO", h, "GPIO5"),
    cable(opc, "SDI", h, "GPIO6"), cable(opc, "SS", h, "GPIO7"),
    cable(bme, "VCC", h, "3V3"), cable(bme, "GND", h, "GND"), cable(bme, "SDA", h, "GPIO41"), cable(bme, "SCL", h, "GPIO42"),
    cable(anemo, "FIL1", h, "GPIO34"), cable(anemo, "FIL2", h, "GND"),
    cable(pluie, "VCC", h, "3V3"), cable(pluie, "GND", h, "GND"), cable(pluie, "AOUT", h, "GPIO2"),
    cable(bat, "+", h, "BAT+"), cable(bat, "-", h, "BAT-"), cable(bat, "+", mt, "IN+"), cable(bat, "-", mt, "IN-"),
    cable(mt, "OUT+", inter, "IN"), cable(inter, "GND", h, "GND"), cable(inter, "CMD", h, "GPIO47"),
    cable(antN, "RF", h, "ANT"), cable(antP, "RF", gw, "ANT"), cable(pc, "USB", h, "USB"),
  );
  bat.cache.polarite = "normale";
  mt.config.potentiometre = 11.54;                                   // 5,00 V
  const appKey = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  const devEui = "70B3D57ED0000001";
  Object.assign(h.config.source, { CLE_DEV_EUI: devEui, CLE_APP_KEY: appKey, OPC_SIMULE: 0, MODE_DIAGNOSTIC: 0,
    PLUIE_BRUT_SEC: pluie.cache.brutSec, PLUIE_BRUT_MOUILLE: pluie.cache.brutMouille });
  Object.assign(gw.config, { alimentee: true, ssid: "LABO-IOT", motDePasse: "cagpoy2027", serveur: "192.168.1.10" });
  Object.assign(srv.config, { virtualisation: true, docker: true, python: true, node: true, projetCopie: true,
    ssid: "LABO-IOT", motDePasse: "cagpoy2027", ipMode: "Fixe", ipFixe: "192.168.1.10",
    pareFeu: { "1700/udp": true, "3001/tcp": true, "3000/tcp": true, "1880/tcp": true, "8080/tcp": true } });
  srv.config.chirpstack = {
    motDePasseChange: true, secretChange: true,
    passerelles: [{ nom: "passerelle-labo", eui: gw.cache.eui }],
    profils: [{ nom: "CagPoY nœud", region: "EU868", mac: "LoRaWAN 1.0.4", rp: "RP002-1.0.3", otaa: true, intervalle: 900, codec: PROJET.codecSource }],
    applications: [{ nom: "CagPoY", id: crypto.randomUUID(), appareils: [{ nom: "cagpoy-ensp", devEui, joinEui: "0000000000000000", profil: "CagPoY nœud",
      appKey: appKey.map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(), file: [] }] }],
  };
  Object.assign(pc.config, { ide: true, paquetHeltec: "3.3.8", radiolib: "7.8.1", bme: true, pilote: true, carte: "Heltec-esp32:esp32:heltec_wireless_stick_lite_V3" });
  Object.assign(poste.config, { ssid: "LABO-IOT", motDePasse: "cagpoy2027" });
  return { m, q };
}

const demarrer = (s: Simulateur) => {
  const srv = s.montage.equipements.find(e => e.type === "serveur")!;
  const h = s.montage.equipements.find(e => e.type === "heltec")!;
  s.lancerPile(srv.id);
  s.televerser(h.id);
};
const csDe = (s: Simulateur) => s.montage.equipements.find(e => e.type === "serveur")!.config.chirpstack;
const aDesMesures = (s: Simulateur) => s.base.mesures.length >= 2;

export const SCENARIOS: Scenario[] = [
  { id: "vide", titre: "Laboratoire vide", categorie: "depart", resume: "Un plan vide : posez vous-même les équipements.", creer: () => nouveau("Mon montage") },
  {
    id: "a-realiser", titre: "Montage à réaliser (comme en vrai)", categorie: "depart",
    resume: "Tout le matériel est posé, dans l'état où il sort de la boîte. À vous de câbler, régler et configurer, en suivant le guide de montage.",
    consigne: "Réaliser le projet de zéro : câbler le nœud, régler le MT3608, vérifier la batterie, configurer la passerelle, le serveur et ChirpStack, téléverser le programme. Objectif : une mesure réelle enregistrée dans la base.",
    creer: () => { const m = nouveau("Montage à réaliser"); poser(m); return m; },
    reussi: aDesMesures,
  },
  {
    id: "fonctionnel", titre: "Projet fonctionnel", categorie: "depart",
    resume: "Le projet entièrement monté et configuré : observez le trajet de chaque trame, du capteur à la base.",
    creer: () => fonctionnel().m, apres: demarrer,
  },
  {
    id: "ex-ip", titre: "Exercice 1 · La passerelle parle dans le vide", categorie: "exercice",
    resume: "Le serveur a redémarré ce matin ; depuis, plus aucune trame n'arrive.",
    consigne: "Les trames partent du nœud mais n'arrivent plus dans ChirpStack. Trouver la cause et la corriger durablement (pas seulement pour aujourd'hui).",
    creer: () => { const { m, q } = fonctionnel("Exercice 1"); q.serveur.config.ipMode = "DHCP"; return m; }, apres: demarrer,
    reussi: s => { const srv = s.montage.equipements.find(e => e.type === "serveur")!; const fixe = srv.config.ipMode === "Fixe" || (s.montage.equipements.find(e => e.type === "routeur")!.config.reservations || []).some((r: any) => r.mac === srv.cache.mac); return fixe && aDesMesures(s); },
  },
  {
    id: "ex-cle", titre: "Exercice 2 · Adhésion refusée", categorie: "exercice",
    resume: "Le moniteur série affiche « Adhésion refusée (-1116) » à chaque réveil.",
    consigne: "Le nœud n'arrive pas à rejoindre le réseau. Trouver pourquoi et le corriger.",
    creer: () => { const { m, q } = fonctionnel("Exercice 2"); const ap = q.serveur.config.chirpstack.applications[0].appareils[0]; ap.appKey = ap.appKey.slice(0, -2) + (ap.appKey.endsWith("00") ? "01" : "00"); return m; },
    apres: demarrer, reussi: aDesMesures,
  },
  {
    id: "ex-codec", titre: "Exercice 3 · Trames non décodées", categorie: "exercice",
    resume: "Les trames arrivent dans ChirpStack, mais la base reste vide et Node-RED note des « trame invalide ».",
    consigne: "Les mesures n'arrivent pas dans la base. Trouver le maillon défaillant et le réparer.",
    creer: () => { const { m, q } = fonctionnel("Exercice 3"); q.serveur.config.chirpstack.profils[0].codec = ""; return m; },
    apres: demarrer, reussi: s => csDe(s).profils.every((p: any) => p.codec.includes("decodeUplink")) && aDesMesures(s),
  },
  {
    id: "ex-bme", titre: "Exercice 4 · Le capteur météo est muet", categorie: "exercice",
    resume: "Les mesures arrivent, mais avec le drapeau 0x04 et une température à 0.",
    consigne: "Le BME280 ne répond pas. Faire le test unitaire du capteur, trouver l'erreur de câblage et la corriger.",
    creer: () => { const { m, q } = fonctionnel("Exercice 4");
      const sda = m.cables.find(c => c.a.eq === q.bme.id && c.a.br === "SDA")!; const scl = m.cables.find(c => c.a.eq === q.bme.id && c.a.br === "SCL")!;
      [sda.b.br, scl.b.br] = [scl.b.br, sda.b.br]; return m; },
    apres: demarrer, reussi: s => s.base.mesures.slice(-2).length === 2 && s.base.mesures.slice(-2).every(x => ((x.drapeaux ?? 0) & 0x04) === 0),
  },
  {
    id: "ex-parefeu", titre: "Exercice 5 · Pare-feu", categorie: "exercice",
    resume: "Tout semble configuré, mais la passerelle n'apparaît jamais « en ligne » dans ChirpStack.",
    consigne: "Trouver ce qui empêche la passerelle de joindre le serveur, et le corriger.",
    creer: () => { const { m, q } = fonctionnel("Exercice 5"); q.serveur.config.pareFeu["1700/udp"] = false; return m; },
    apres: demarrer, reussi: aDesMesures,
  },
  {
    id: "ex-version", titre: "Exercice 6 · Mauvaise version LoRaWAN", categorie: "exercice",
    resume: "ChirpStack signale « MIC invalide » alors que les clés ont été vérifiées deux fois.",
    consigne: "Les clés sont bonnes, et pourtant l'adhésion échoue. Trouver le réglage en cause.",
    creer: () => { const { m, q } = fonctionnel("Exercice 6"); q.serveur.config.chirpstack.profils[0].mac = "LoRaWAN 1.1.0"; return m; },
    apres: demarrer, reussi: aDesMesures,
  },
  {
    id: "ex-mt3608", titre: "Exercice 7 · Avant de brancher l'OPC", categorie: "exercice",
    resume: "Un camarade a tout câblé, mais n'a pas encore branché la batterie. Il vous demande de vérifier avant.",
    consigne: "Vérifier le montage AVANT de brancher la batterie (multimètre, tests unitaires), corriger ce qui détruirait un composant, puis brancher la batterie (sur BAT+ et BAT− de la carte, et sur l'entrée du MT3608) et obtenir une mesure sans drapeau « OPC muet ».",
    creer: () => { const { m, q } = fonctionnel("Exercice 7");
      q.mt3608.config.potentiometre = 38.46; q.batterie.cache.polarite = "inversée";
      m.cables = m.cables.filter(c => c.a.eq !== q.batterie.id && c.b.eq !== q.batterie.id); return m; },
    apres: s => s.lancerPile(s.montage.equipements.find(e => e.type === "serveur")!.id),
    reussi: s => s.montage.equipements.every(e => !e.endommage) && s.base.mesures.some(x => ((x.drapeaux ?? 0) & 0x01) === 0),
  },
];

export const appKeyAleatoire = () => aleatoireHex(32);

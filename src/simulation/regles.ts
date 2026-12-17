// Vérificateur de règles : le montage respecte-t-il le guide de montage ?
// Chaque règle dit ce qui ne va pas, où le corriger et quelle section du guide relire.
import { PROJET } from "../projet/projet";
import { ADC1, GPIO_RADIO, GPIO_RESERVES_CARTE, tensionMt3608 } from "./catalogue";
import type { Simulateur } from "./moteur";
import { recevoir, gainAntenne } from "./radio";
import { wifi } from "./reseau";
import { encoderTrame } from "./trame";
import type { Equipement } from "./types";

export type Statut = "ok" | "erreur" | "attention";
export interface Resultat {
  id: string; phase: string; titre: string; statut: Statut; message: string;
  /** Équipement et onglet où corriger. */
  eq?: string; onglet?: string; guide?: string;
}

const norm = (s: unknown) => String(s ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();

/** Le codec collé dans ChirpStack décode-t-il une trame comme le vrai codec du projet ? */
export function codecConforme(source: string): { ok: boolean; raison?: string } {
  if (!source.trim()) return { ok: false, raison: "aucun codec : coller le fichier codec-cagpoy.js dans l'onglet Codec du profil" };
  const trame = encoderTrame({ classes: Array.from({ length: 16 }, (_, i) => 1000 - i * 50), duree_s: 20, debit_ml_s: 5.5,
    temperature: 24.3, humidite: 71.5, pression: 935.2, vent_ms: 1.4, pluie: 12, batterie_mv: 3987, drapeaux: 0x10 });
  const executer = (code: string) => new Function(code + "\n;return decodeUplink;")()({ bytes: trame, fPort: 1, variables: {} });
  try {
    const attendu = JSON.stringify(executer(PROJET.codecSource));
    const obtenu = JSON.stringify(executer(source));
    return attendu === obtenu ? { ok: true } : { ok: false, raison: "le codec ne décode pas la trame CagPoY comme le fichier codec-cagpoy.js du projet" };
  } catch (e: any) {
    return { ok: false, raison: "le codec provoque une erreur JavaScript : " + e.message };
  }
}

export function verifier(s: Simulateur): Resultat[] {
  const m = s.montage;
  const R: Resultat[] = [];
  const ajout = (r: Omit<Resultat, "statut" | "message"> & { ok: boolean | "attention"; si: string; sinon: string }) =>
    R.push({ id: r.id, phase: r.phase, titre: r.titre, eq: r.eq, onglet: r.onglet, guide: r.guide,
             statut: r.ok === true ? "ok" : r.ok === "attention" ? "attention" : "erreur", message: r.ok === true ? r.si : r.sinon });
  const tous = (t: string) => m.equipements.filter(e => e.type === t);
  const un = (t: string) => tous(t)[0];
  const relies = (a: Equipement, ba: string, b: Equipement, bb: string) => s.elec.relie([a.id, ba], [b.id, bb]);

  const srv = un("serveur"), gw = un("passerelle"), h = un("heltec"), pc = un("pcprog");

  /* --------------------------------------------------------- serveur */
  if (srv) {
    const c = srv.config;
    ajout({ id: "srv-docker", phase: "1. Serveur", titre: "Service Docker démarré", eq: srv.id, onglet: "systeme", guide: "1.1",
      ok: c.serviceDocker, si: "Docker répond.", sinon: "Docker ne répond pas : sudo systemctl enable --now docker." });
    const manque = [!c.docker && "Docker", !c.python && "Python", !c.node && "Node.js", !c.projetCopie && "le dossier du projet"].filter(Boolean);
    ajout({ id: "srv-logiciels", phase: "1. Serveur", titre: "Logiciels installés", eq: srv.id, onglet: "systeme", guide: "1.2",
      ok: manque.length === 0, si: "Docker, Python, Node.js et le projet sont présents.", sinon: `Il manque : ${manque.join(", ")}.` });
    const w = wifi(m, srv, s.dhcp);
    ajout({ id: "srv-wifi", phase: "1. Serveur", titre: "Serveur sur le Wi-Fi du labo", eq: srv.id, onglet: "reseau", guide: "1.4",
      ok: w.connecte, si: `Connecté, adresse ${w.ip}.`, sinon: `Non connecté : ${w.raison}.` });
    const reserve = (un("routeur")?.config.reservations || []).some((r: any) => r.mac === srv.cache.mac);
    ajout({ id: "srv-ipfixe", phase: "1. Serveur", titre: "Adresse du serveur fixe", eq: srv.id, onglet: "reseau", guide: "1.4",
      ok: c.ipMode === "Fixe" || reserve ? true : "attention", si: "L'adresse ne changera pas au redémarrage.",
      sinon: "En DHCP, l'adresse peut changer au prochain redémarrage : la passerelle enverrait alors dans le vide. Choisir une adresse fixe ou une réservation." });
    const portGw = gw?.config.protocole === "Basic Station" ? "3001/tcp" : "1700/udp";
    ajout({ id: "srv-parefeu-gw", phase: "1. Serveur", titre: `Pare-feu : port ${portGw} ouvert`, eq: srv.id, onglet: "reseau", guide: "1.5",
      ok: c.pareFeu[portGw], si: "La passerelle peut joindre le serveur.", sinon: `La passerelle utilise le port ${portGw} : l'ouvrir dans le pare-feu.` });
    const web = ["3000/tcp", "1880/tcp"].filter(p => !c.pareFeu[p]);
    ajout({ id: "srv-parefeu-web", phase: "1. Serveur", titre: "Pare-feu : pages pour les utilisateurs", eq: srv.id, onglet: "reseau", guide: "1.5",
      ok: web.length === 0 ? true : "attention", si: "Grafana et la page CagPoY sont accessibles depuis le Wi-Fi.", sinon: `Ports fermés : ${web.join(", ")}. Les autres postes ne verront pas les pages.` });
    ajout({ id: "srv-pile", phase: "2. Pile logicielle", titre: "Pile démarrée", eq: srv.id, onglet: "systeme", guide: "2.1",
      ok: s.etatPile(srv.id) === "lancee", si: "ChirpStack, Mosquitto, Node-RED, la base et Grafana tournent.", sinon: "Lancer ./demarrer.sh sur le serveur." });
    const secu = [!c.chirpstack.motDePasseChange && "mot de passe admin de ChirpStack", !c.chirpstack.secretChange && "secret de ChirpStack", c.mosquittoAnonyme && "accès anonyme à Mosquitto"].filter(Boolean);
    ajout({ id: "srv-securite", phase: "2. Pile logicielle", titre: "Sécurité avant déploiement", eq: srv.id, onglet: "chirpstack", guide: "2.3",
      ok: secu.length === 0 ? true : "attention", si: "Réglages de sécurité faits.", sinon: `À faire avant un vrai déploiement : ${secu.join(", ")}.` });
  } else R.push({ id: "srv", phase: "1. Serveur", titre: "Serveur", statut: "erreur", message: "Aucun ordinateur serveur dans le montage." });

  /* ------------------------------------------------------- passerelle */
  if (gw) {
    const ant = antenneSur(s, gw.id, "ANT");
    ajout({ id: "gw-antenne", phase: "3. Passerelle", titre: "Antenne 868 MHz sur la passerelle", eq: gw.id, onglet: "cablage", guide: "3.1",
      ok: !!ant && ant.config.frequence === "868 MHz", si: "Antenne 868 MHz vissée.", sinon: ant ? `Antenne ${ant.config.frequence} : il faut une antenne 868 MHz.` : "Visser une antenne avant la mise sous tension." });
    ajout({ id: "gw-alim", phase: "3. Passerelle", titre: "Passerelle alimentée", eq: gw.id, onglet: "config", guide: "3.1",
      ok: gw.config.alimentee, si: "Sous tension.", sinon: "Brancher l'alimentation." });
    const w = wifi(m, gw, s.dhcp);
    ajout({ id: "gw-wifi", phase: "3. Passerelle", titre: "Passerelle sur le Wi-Fi", eq: gw.id, onglet: "config", guide: "3.2",
      ok: w.connecte, si: `Connectée, adresse ${w.ip}.`, sinon: `Non connectée : ${w.raison}.` });
    ajout({ id: "gw-freq", phase: "3. Passerelle", titre: "Plan de fréquences EU868", eq: gw.id, onglet: "config", guide: "3.2",
      ok: gw.config.frequence === "EU868", si: "EU868, comme le nœud.", sinon: `Réglée en ${gw.config.frequence} : le nœud émet en EU868, elle ne l'entendra pas.` });
    const ipSrv = srv ? wifi(m, srv, s.dhcp).ip : undefined;
    const basic = gw.config.protocole === "Basic Station";
    const adr = String(gw.config.serveur || "");
    const bonneAdr = basic ? adr === `ws://${ipSrv}:3001` : adr === ipSrv && Number(gw.config.portMontant) === 1700 && Number(gw.config.portDescendant) === 1700;
    ajout({ id: "gw-serveur", phase: "3. Passerelle", titre: "Adresse et ports du serveur", eq: gw.id, onglet: "config", guide: "3.2",
      ok: !!ipSrv && bonneAdr, si: `Envoie vers ${adr}.`,
      sinon: !ipSrv ? "Le serveur n'a pas d'adresse sur le réseau." : basic ? `Attendu : ws://${ipSrv}:3001 (saisi : « ${adr} »).` : `Attendu : ${ipSrv}, ports 1700 et 1700 (saisi : « ${adr} », ${gw.config.portMontant}/${gw.config.portDescendant}).` });
    const declaree = srv?.config.chirpstack.passerelles.some((g: any) => norm(g.eui) === norm(gw.cache.eui));
    ajout({ id: "gw-declaree", phase: "3. Passerelle", titre: "Passerelle déclarée dans ChirpStack", eq: srv?.id, onglet: "chirpstack", guide: "3.3",
      ok: !!declaree, si: "Son identifiant est connu de ChirpStack.", sinon: `Déclarer la passerelle (Gateway ID ${gw.cache.eui}) dans ChirpStack.` });
  } else R.push({ id: "gw", phase: "3. Passerelle", titre: "Passerelle", statut: "erreur", message: "Aucune passerelle dans le montage." });

  /* ------------------------------------------------------- ChirpStack */
  if (srv) {
    const cs = srv.config.chirpstack;
    const p = cs.profils[0];
    ajout({ id: "cs-profil", phase: "5. ChirpStack", titre: "Profil d'appareil", eq: srv.id, onglet: "chirpstack", guide: "5.1",
      ok: !!p && p.region === "EU868" && /1\.0\.[234]/.test(p.mac) && p.otaa,
      si: `${p?.nom} : EU868, ${p?.mac}, OTAA.`,
      sinon: !p ? "Créer un profil d'appareil." : p.region !== "EU868" ? `Région ${p.region} : choisir EU868.` : !p.otaa ? "Cocher « Device supports OTAA »." : `${p.mac} : le programme du nœud est en LoRaWAN 1.0.4.` });
    const codec = p ? codecConforme(p.codec) : { ok: false, raison: "aucun profil" };
    ajout({ id: "cs-codec", phase: "5. ChirpStack", titre: "Codec du profil", eq: srv.id, onglet: "chirpstack", guide: "5.1",
      ok: codec.ok, si: "Le codec décode la trame comme le projet.", sinon: codec.raison! });
    if (h) {
      const fl = h.config.flash?.config ?? h.config.source;
      const ap = cs.applications.flatMap((a: any) => a.appareils).find((a: any) => norm(a.devEui) === norm(fl.CLE_DEV_EUI));
      ajout({ id: "cs-appareil", phase: "5. ChirpStack", titre: "Nœud déclaré dans ChirpStack", eq: srv.id, onglet: "chirpstack", guide: "5.3",
        ok: !!ap, si: `Appareil « ${ap?.nom} » trouvé.`, sinon: `Aucun appareil avec le DevEUI ${fl.CLE_DEV_EUI} : l'ajouter dans une application.` });
      if (ap) {
        const cle = (fl.CLE_APP_KEY as number[]).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
        ajout({ id: "cs-cle", phase: "5. ChirpStack", titre: "AppKey identique des deux côtés", eq: h.id, onglet: "programme", guide: "7.1",
          ok: norm(ap.appKey) === cle, si: "Les clés concordent.", sinon: "L'AppKey de config.h diffère de celle de ChirpStack : l'adhésion échouera (MIC invalide)." });
      }
    }
  }

  /* ------------------------------------------------- programmation */
  if (pc) {
    const c = pc.config;
    const manque = [!c.ide && "l'outil Arduino", !c.paquetHeltec && "le paquet de cartes Heltec", !c.radiolib && "RadioLib", !c.bme && "Adafruit BME280", !c.pilote && "l'accès au port série (groupe dialout)"].filter(Boolean);
    ajout({ id: "pc-outils", phase: "4. Programmation", titre: "Outils de programmation", eq: pc.id, onglet: "config", guide: "4.1",
      ok: manque.length === 0, si: "Tout est installé.", sinon: `Il manque : ${manque.join(", ")}.` });
    ajout({ id: "pc-radiolib", phase: "4. Programmation", titre: "RadioLib en version 7", eq: pc.id, onglet: "config", guide: "4.1",
      ok: !c.radiolib || c.radiolib.startsWith("7"), si: "Version compatible.", sinon: "RadioLib 8 ne compile pas le programme : installer la 7.8.1." });
    ajout({ id: "pc-carte", phase: "4. Programmation", titre: "Carte choisie dans l'outil Arduino", eq: pc.id, onglet: "config", guide: "7.5",
      ok: c.carte.includes("stick_lite_V3") ? true : c.carte.includes("V3") ? "attention" : false, si: "Heltec Wireless Stick Lite(V3).",
      sinon: c.carte ? "Choisir « Heltec Wireless Stick Lite(V3) »." : "Aucune carte choisie." });
  }

  /* ------------------------------------------------------------ nœud */
  if (h) {
    const fl = h.config.flash?.config ?? h.config.source;
    const ant = antenneSur(s, h.id, "ANT");
    ajout({ id: "n-antenne", phase: "6. Câblage", titre: "Antenne 868 MHz sur le nœud", eq: h.id, onglet: "cablage", guide: "6.3",
      ok: !!ant && ant.config.frequence === "868 MHz", si: "Antenne vissée.", sinon: "Visser l'antenne 868 MHz avant toute mise sous tension : sans elle, la radio peut se détruire." });
    const bat = un("batterie");
    if (bat) {
      const inv = (bat.cache.polarite === "inversée") !== Boolean(bat.config.connecteurRetourne);
      ajout({ id: "n-polarite", phase: "6. Câblage", titre: "Polarité du connecteur de batterie", eq: bat.id, onglet: "config", guide: "6.3",
        ok: !inv, si: "Le + arrive bien sur le +.", sinon: "Connecteur inversé : le mesurer au multimètre et le retourner AVANT de brancher." });
    }
    const mt = un("mt3608");
    if (mt) {
      const v = tensionMt3608(mt.config.potentiometre);
      ajout({ id: "n-mt3608", phase: "6. Câblage", titre: "MT3608 réglé à 5,0 V", eq: mt.id, onglet: "config", guide: "6.3",
        ok: v >= 4.9 && v <= 5.1, si: `${v.toFixed(2).replace(".", ",")} V.`, sinon: `Sortie à ${v.toFixed(2).replace(".", ",")} V : la régler à 5,0 V au multimètre avant de brancher l'OPC.` });
    }
    const opc = un("opc"), it = un("inter");
    if (opc) {
      const spi = relies(opc, "SCK", h, "GPIO" + fl.OPC_SCK) && relies(opc, "SDO", h, "GPIO" + fl.OPC_MISO) && relies(opc, "SDI", h, "GPIO" + fl.OPC_MOSI) && relies(opc, "SS", h, "GPIO" + fl.OPC_SS);
      ajout({ id: "n-opc-spi", phase: "6. Câblage", titre: "OPC-R2 : bus SPI", eq: opc.id, onglet: "cablage", guide: "6.1",
        ok: spi, si: `SCK ${fl.OPC_SCK}, SDO→${fl.OPC_MISO}, SDI→${fl.OPC_MOSI}, SS ${fl.OPC_SS}.`, sinon: `Relier SCK→GPIO ${fl.OPC_SCK}, SDO→GPIO ${fl.OPC_MISO}, SDI→GPIO ${fl.OPC_MOSI}, SS→GPIO ${fl.OPC_SS} (valeurs de config.h).` });
      const parInter = it && relies(opc, "VCC", it, "OUT");
      const parMt = mt && relies(opc, "VCC", mt, "OUT+");
      ajout({ id: "n-opc-alim", phase: "6. Câblage", titre: "OPC-R2 : alimentation commutée", eq: opc.id, onglet: "cablage", guide: "6.2",
        ok: parInter ? true : parMt ? "attention" : false, si: "VCC sur la sortie de l'interrupteur 5 V.",
        sinon: parMt ? "VCC directement sur le MT3608 : l'OPC tourne en permanence et vide la batterie en quelques jours." : "Relier VCC à la sortie OUT de l'interrupteur 5 V." });
      ajout({ id: "n-opc-masse", phase: "6. Câblage", titre: "OPC-R2 : masse commune", eq: opc.id, onglet: "cablage", guide: "6.1",
        ok: s.elec.masseCommune(opc, "GND", h.id), si: "GND relié à la masse de la carte.", sinon: "Relier GND à la masse de la carte." });
    }
    if (it) {
      ajout({ id: "n-inter", phase: "6. Câblage", titre: "Interrupteur 5 V", eq: it.id, onglet: "cablage", guide: "6.2",
        ok: !!mt && relies(it, "IN", mt, "OUT+") && relies(it, "CMD", h, "GPIO" + fl.OPC_ALIM) && s.elec.masseCommune(it, "GND", h.id) && it.config.resistanceGrille,
        si: `IN sur le MT3608, CMD sur GPIO ${fl.OPC_ALIM}, masse commune.`,
        sinon: !it.config.resistanceGrille ? "Monter la résistance de 100 kΩ entre grille et source : sans elle, l'OPC reste à moitié alimenté." : `Relier IN au OUT+ du MT3608, CMD au GPIO ${fl.OPC_ALIM}, GND à la masse.` });
    }
    const bme = un("bme");
    if (bme) {
      const ok = relies(bme, "SDA", h, "GPIO" + fl.I2C_SDA) && relies(bme, "SCL", h, "GPIO" + fl.I2C_SCL);
      const swap = relies(bme, "SDA", h, "GPIO" + fl.I2C_SCL) && relies(bme, "SCL", h, "GPIO" + fl.I2C_SDA);
      ajout({ id: "n-bme", phase: "6. Câblage", titre: "BME280 : bus I2C", eq: bme.id, onglet: "cablage", guide: "6.1",
        ok, si: `SDA→GPIO ${fl.I2C_SDA}, SCL→GPIO ${fl.I2C_SCL}.`, sinon: swap ? "SDA et SCL sont inversés." : `Relier SDA→GPIO ${fl.I2C_SDA} et SCL→GPIO ${fl.I2C_SCL}.` });
      const v = s.elec.tension(bme.id, "VCC");
      ajout({ id: "n-bme-alim", phase: "6. Câblage", titre: "BME280 : alimentation 3,3 V", eq: bme.id, onglet: "cablage", guide: "6.1",
        ok: relies(bme, "VCC", h, "3V3") && s.elec.masseCommune(bme, "GND", h.id), si: "VCC sur 3V3, GND sur la masse.", sinon: v && v > 3.6 ? "VCC reçoit plus de 3,6 V : le module grille." : "Relier VCC au 3V3 et GND à la masse de la carte." });
    }
    const an = un("anemo");
    if (an) {
      const sig = relies(an, "FIL1", h, "GPIO" + fl.ANEMO_PIN) || relies(an, "FIL2", h, "GPIO" + fl.ANEMO_PIN);
      const masse = s.elec.masseCommune(an, "FIL1", h.id) || s.elec.masseCommune(an, "FIL2", h.id);
      ajout({ id: "n-anemo", phase: "6. Câblage", titre: "Anémomètre", eq: an.id, onglet: "cablage", guide: "6.1",
        ok: sig && masse, si: `Un fil sur GPIO ${fl.ANEMO_PIN}, l'autre à la masse.`, sinon: `Relier un fil au GPIO ${fl.ANEMO_PIN} et l'autre à GND.` });
    }
    const pl = un("pluie");
    if (pl) {
      ajout({ id: "n-pluie", phase: "6. Câblage", titre: "Capteur de pluie", eq: pl.id, onglet: "cablage", guide: "6.1",
        ok: relies(pl, "AOUT", h, "GPIO" + fl.PLUIE_PIN) && relies(pl, "VCC", h, "3V3") && s.elec.masseCommune(pl, "GND", h.id),
        si: `AOUT sur GPIO ${fl.PLUIE_PIN}, alimenté en 3,3 V.`, sinon: `Relier AOUT→GPIO ${fl.PLUIE_PIN}, VCC→3V3, GND→masse.` });
      ajout({ id: "n-pluie-adc", phase: "7. Programme", titre: "Broche de pluie analogique", eq: h.id, onglet: "programme", guide: "6.1",
        ok: ADC1.includes(Number(fl.PLUIE_PIN)), si: "Entrée analogique ADC1, utilisable avec la radio.", sinon: `GPIO ${fl.PLUIE_PIN} n'est pas une entrée ADC1 (1 à 10) : la lecture sera fausse.` });
    }
    const pris = ["OPC_SCK", "OPC_MISO", "OPC_MOSI", "OPC_SS", "OPC_ALIM", "I2C_SDA", "I2C_SCL", "ANEMO_PIN", "PLUIE_PIN"]
      .filter(k => [...GPIO_RESERVES_CARTE, ...GPIO_RADIO].includes(Number(fl[k])));
    ajout({ id: "n-reserves", phase: "7. Programme", titre: "Broches réservées évitées", eq: h.id, onglet: "programme", guide: "6.1",
      ok: pris.length === 0, si: "Aucune broche de la radio, de la LED ou de la batterie n'est utilisée.", sinon: `${pris.join(", ")} sur une broche réservée (radio 8-14, LED 35, Vext 36, batterie 37).` });
    const dommages = m.equipements.filter(e => e.endommage);
    ajout({ id: "n-dommages", phase: "6. Câblage", titre: "Aucun composant détruit", eq: dommages[0]?.id, onglet: "config", guide: "6.3",
      ok: dommages.length === 0, si: "Tous les composants sont intacts.", sinon: dommages.map(d => `${d.nom} : ${d.endommage}`).join(" ") });

    /* ------------------------------------------------------- programme */
    ajout({ id: "p-flash", phase: "7. Programme", titre: "Programme téléversé et à jour", eq: h.id, onglet: "programme", guide: "7.5",
      ok: !h.config.flash ? false : JSON.stringify(h.config.flash.config) === JSON.stringify(h.config.source) ? true : "attention",
      si: "La carte exécute la version actuelle de config.h.", sinon: h.config.flash ? "config.h a changé depuis le téléversement : téléverser à nouveau." : "Aucun programme dans la carte : téléverser." });
    const zero = /^0+$/.test(norm(fl.CLE_DEV_EUI)) || (fl.CLE_APP_KEY as number[]).every(x => x === 0);
    ajout({ id: "p-cles", phase: "7. Programme", titre: "Clés LoRaWAN renseignées", eq: h.id, onglet: "programme", guide: "7.1",
      ok: !zero, si: "DevEUI et AppKey saisis.", sinon: "Recopier le DevEUI et l'AppKey de ChirpStack dans config.h." });
    ajout({ id: "p-simule", phase: "7. Programme", titre: "Comptages réels (OPC_SIMULE à 0)", eq: h.id, onglet: "programme", guide: "7.1",
      ok: !fl.OPC_SIMULE ? true : "attention", si: "Le nœud lit le vrai capteur.", sinon: "OPC_SIMULE vaut 1 : les comptages sont inventés. Le passer à 0 une fois l'OPC branché." });
    ajout({ id: "p-diag", phase: "7. Programme", titre: "Mode diagnostic désactivé", eq: h.id, onglet: "programme", guide: "11.2",
      ok: !fl.MODE_DIAGNOSTIC ? true : "attention", si: "Le nœud mesure et envoie.", sinon: "MODE_DIAGNOSTIC vaut 1 : le nœud n'envoie rien. Le remettre à 0 avant l'installation." });
    if (pl) {
      const ecart = Math.abs(Number(fl.PLUIE_BRUT_SEC) - pl.cache.brutSec) + Math.abs(Number(fl.PLUIE_BRUT_MOUILLE) - pl.cache.brutMouille);
      ajout({ id: "p-pluie", phase: "7. Programme", titre: "Capteur de pluie étalonné", eq: h.id, onglet: "programme", guide: "7.4",
        ok: ecart < 120 ? true : "attention", si: "Valeurs sec et mouillé relevées sur le capteur.", sinon: "Relever les valeurs brutes sec et mouillé (test « p ») et les recopier dans config.h." });
    }
    ajout({ id: "p-vbat", phase: "7. Programme", titre: "Mesure de la batterie", eq: h.id, onglet: "programme", guide: "7.3",
      ok: String(fl.VBAT_CTRL_ACTIF) === h.cache.ctrlActif, si: "Commande du pont réglée pour cette carte.", sinon: "Lecture de batterie proche de 0 : inverser VBAT_CTRL_ACTIF (HIGH ↔ LOW) et comparer au multimètre." });

    /* ---------------------------------------------------- radio, autonomie */
    if (gw) {
      const d = Math.hypot(h.x - gw.x, h.y - gw.y) * m.echelle;
      const gains = { antenneEmetteur: gainAntenne(antenneSur(s, h.id, "ANT")?.config as any), antenneRecepteur: gainAntenne(antenneSur(s, gw.id, "ANT")?.config as any) };
      const sf12 = recevoir({ distanceM: d, masquage: 4, sf: 12, ...gains }), sf7 = recevoir({ distanceM: d, masquage: 4, sf: 7, ...gains });
      ajout({ id: "r-portee", phase: "10. Installation", titre: "Portée radio", eq: h.id, onglet: "cablage", guide: "10.2",
        ok: sf7.recue ? true : sf12.recue ? "attention" : false, si: `${Math.round(d)} m, environ ${sf7.rssi} dBm : marge confortable.`,
        sinon: sf12.recue ? `${Math.round(d)} m : liaison possible seulement en SF lent (${sf12.rssi} dBm), plus coûteuse en batterie.` : `${Math.round(d)} m : liaison impossible (${sf12.rssi} dBm). Rapprocher le nœud ou surélever l'antenne.` });
    }
    const jours = autonomie(s, h);
    ajout({ id: "a-autonomie", phase: "10. Installation", titre: "Autonomie estimée", eq: h.id, guide: "3.2 (dossier)",
      ok: jours >= 30, si: `Environ ${Math.round(jours)} jours sur la batterie.`, sinon: `Environ ${Math.round(jours)} jours : moins d'un mois. Vérifier que l'OPC est coupé entre les mesures.` });
  }

  /* ------------------------------------------------------- base */
  if (srv && s.etatPile(srv.id) === "lancee") {
    const sansPos = s.base.noeuds.filter(n => n.latitude === null);
    ajout({ id: "b-positions", phase: "9. Base", titre: "Positions des nœuds saisies", eq: srv.id, onglet: "base", guide: "9.1",
      ok: s.base.noeuds.length && !sansPos.length ? true : "attention", si: "Tous les nœuds sont placés sur la carte.",
      sinon: s.base.noeuds.length ? `Sans position : ${sansPos.map(n => n.nom).join(", ")}.` : "Aucun nœud n'a encore émis." });
  }
  return R;
}

function antenneSur(s: Simulateur, eqId: string, br: string): Equipement | null {
  const c = s.montage.cables.find(c => (c.a.eq === eqId && c.a.br === br) || (c.b.eq === eqId && c.b.br === br));
  if (!c) return null;
  const e = s.eq(c.a.eq === eqId ? c.b.eq : c.a.eq);
  return e?.type === "antenne" ? e : null;
}

/** Autonomie en jours : OPC coupé entre les mesures ou non, carte éveillée ~30 s par cycle. */
export function autonomie(s: Simulateur, h: Equipement): number {
  const fl = h.config.flash?.config ?? h.config.source;
  const periode = Number(fl.PERIODE_MIN_DEFAUT) || 15, cycles = (24 * 60) / periode;
  const opc = s.montage.equipements.find(e => e.type === "opc"), it = s.montage.equipements.find(e => e.type === "inter");
  const commute = opc && it && s.elec.relie([opc.id, "VCC"], [it.id, "OUT"]);
  const iOpcBatterie = (0.2 * 5) / (0.85 * 3.7);                        // A tirés sur la batterie quand l'OPC tourne
  const opcJour = !opc || fl.OPC_SIMULE ? 0 : commute ? iOpcBatterie * 28 / 3600 * cycles * 1000 : iOpcBatterie * 24 * 1000;
  const carteJour = 0.05 * 30 / 3600 * cycles * 1000 + 0.02 * 24;        // mAh : éveil + sommeil
  const bat = s.montage.equipements.find(e => e.type === "batterie");
  return ((bat?.cache.capacite ?? 10000) * 0.9) / (opcJour + carteJour);
}

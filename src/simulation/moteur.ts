// Moteur du simulateur CagPoY : horloge, file d'événements, nœuds, passerelle, serveur.
//
// Règle d'or : chaque comportement reproduit le vrai projet (programme du nœud,
// ChirpStack, Node-RED avec ses vrais blocs, schéma de la base, lanceur).
import { PROJET } from "../projet/projet";
import { Base } from "./base";
import { ADC1, brochesDe, tensionMt3608 } from "./catalogue";
import { analyser, type AnalyseElectrique } from "./electrique";
import { air, comptesOpc, gauss, hasard, type Air } from "./environnement";
import { gainAntenne, recevoir, sfAdr, tempsAntenne, type FacteurEtalement } from "./radio";
import { Dhcp, SERVICES, wifi, type EtatWifi } from "./reseau";
import { DRAP, encoderTrame, enBase64, enHex, type Mesure } from "./trame";
import type { AppareilChirpStack, Equipement, Montage, ProfilChirpStack } from "./types";

export interface Couche { nom: string; champs: [string, string][] }
export interface EvenementReseau {
  id: number; t: number; de: string; vers: string; protocole: string; resume: string;
  statut: "ok" | "echec" | "info"; raison?: string; couches: Couche[];
  /** Appareil ChirpStack concerné (pour écarter la trame d'essai des tests d'intégration). */
  appareil?: string;
}
interface Tache { t: number; ordre: number; nom: string; action: () => void }

interface SessionNoeud { devAddr: string; fCnt: number; sf: FacteurEtalement }
interface EtatNoeud { nbReveils: number; periodeMin: number; session: SessionNoeud | null; devNonce: number; prochain: number | null; alimente: boolean }
interface EvenementChirpStack { t: number; type: string; detail: string; objet?: unknown; json?: unknown }
interface SessionServeur { devEui: string; devAddr: string; fCntUp: number; nbUp: number; sf: FacteurEtalement; snrs: number[] }

export interface PageNavigateur {
  ok: boolean; titre: string; type: "chirpstack" | "cagpoy" | "nodered" | "grafana" | "csv" | "erreur";
  message?: string; code?: string;
}

const DEPART = (() => { const d = new Date(); d.setUTCHours(5, 0, 0, 0); return d.getTime(); })();  // 6 h à Yaoundé
const hexOctets = (o: number[]) => o.map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
const normHex = (s: string) => String(s || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
const f1 = (v: number, d = 1) => v.toFixed(d);

export class Simulateur {
  temps = DEPART;
  vitesse = 60;                 // secondes simulées par seconde réelle
  pasAPas = false;
  enPause = false;
  journal: EvenementReseau[] = [];
  serie = new Map<string, string[]>();
  serveurConsole = new Map<string, string[]>();
  csEvenements = new Map<string, EvenementChirpStack[]>();
  csJournal: string[] = [];
  mqtt: { t: number; sujet: string; taille: number }[] = [];
  debugNodeRed: { t: number; nom: string; texte: string }[] = [];
  base = new Base();
  dhcp = new Dhcp();
  /** Envoi facultatif des trames vers la vraie pile (mode réel). */
  relaisReel: ((evenement: unknown) => void) | null = null;

  private file: Tache[] = [];
  private ordre = 0;
  private idEv = 0;
  private noeuds = new Map<string, EtatNoeud>();
  private sessions = new Map<string, SessionServeur>();
  private csPasserelles = new Map<string, number>();
  private pile = new Map<string, "arretee" | "demarrage" | "lancee">();
  private gpioHaut = new Set<string>();
  private flowNodeRed: Record<string, unknown> = {};
  private ecouteurs = new Set<() => void>();
  private rng = hasard(20271);
  elec: AnalyseElectrique;
  montage: Montage;

  constructor(montage: Montage) {
    this.montage = montage;
    // Anciennes sauvegardes : « virtualisation » est devenu « serviceDocker » (serveur sous Linux).
    for (const e of montage.equipements) if (e.type === "serveur" && e.config.serviceDocker === undefined) { e.config.serviceDocker = e.config.virtualisation ?? false; delete e.config.virtualisation; }
    this.elec = analyser(montage, {});
    this.planifier(this.temps + 30e3, "statistiques des passerelles", () => this.statsPasserelles());
    this.planifier(this.temps + 300e3, "surveillance des silences", () => this.silences());
    this.modifie();
  }

  /* ------------------------------------------------------------ outils */
  abonner(f: () => void) { this.ecouteurs.add(f); return () => { this.ecouteurs.delete(f); }; }
  notifier() { for (const f of this.ecouteurs) f(); }
  eq(id: string) { return this.montage.equipements.find(e => e.id === id); }
  private parType(t: string) { return this.montage.equipements.filter(e => e.type === t); }
  heure(t = this.temps) { return new Date(t).toISOString().replace(/\.\d+Z$/, "Z"); }

  ecrireSerie(id: string, texte: string) {
    const l = this.serie.get(id) ?? this.serie.set(id, []).get(id)!;
    for (const x of texte.split("\n")) l.push(x);
    if (l.length > 400) l.splice(0, l.length - 400);
  }
  private console(id: string, texte: string) {
    const l = this.serveurConsole.get(id) ?? this.serveurConsole.set(id, []).get(id)!;
    l.push(texte);
    if (l.length > 300) l.splice(0, l.length - 300);
  }
  private evenement(e: Omit<EvenementReseau, "id" | "t"> & { t?: number }) {
    const ev = { id: ++this.idEv, t: e.t ?? this.temps, ...e };
    this.journal.push(ev);
    if (this.journal.length > 600) this.journal.splice(0, this.journal.length - 600);
    return ev;
  }
  private planifier(t: number, nom: string, action: () => void) {
    this.file.push({ t, ordre: ++this.ordre, nom, action });
    this.file.sort((a, b) => a.t - b.t || a.ordre - b.ordre);
  }
  prochaineTache() { return this.file[0]; }

  /** Avance l'horloge de `ms` simulées en exécutant les tâches échues. */
  avancer(ms: number) {
    const fin = this.temps + ms;
    while (this.file.length && this.file[0].t <= fin) {
      const t = this.file.shift()!;
      this.temps = Math.max(this.temps, t.t);
      t.action();
    }
    this.temps = fin;
    this.notifier();
  }
  /** Mode pas à pas : exécute la prochaine tâche seulement. */
  etape() {
    const t = this.file.shift();
    if (!t) return;
    this.temps = Math.max(this.temps, t.t);
    t.action();
    this.notifier();
  }

  /* ---------------------------------------------------- électricité */
  private usb(): Set<string> {
    const s = new Set<string>();
    for (const c of this.montage.cables) {
      const [a, b] = [this.eq(c.a.eq), this.eq(c.b.eq)];
      if (a?.type === "heltec" && c.a.br === "USB" && b?.type === "pcprog") s.add(a.id);
      if (b?.type === "heltec" && c.b.br === "USB" && a?.type === "pcprog") s.add(b.id);
    }
    return s;
  }
  private analyser() { return analyser(this.montage, { gpioHaut: this.gpioHaut, usb: this.usb() }); }

  /** À appeler après toute modification du montage (câble, réglage, équipement). */
  modifie() {
    this.elec = this.analyser();
    for (const d of this.elec.dommages) this.casser(d.eq, d.raison);
    if (this.elec.dommages.length) this.elec = this.analyser();
    // Mises sous tension et coupures des cartes.
    for (const h of this.parType("heltec")) {
      const st = this.etatNoeud(h.id);
      const alim = this.elec.heltecAlimentee(h.id);
      if (alim && !st.alimente) this.demarrerCarte(h);
      if (!alim && st.alimente) { st.session = null; st.prochain = null; this.retirerTaches("cycle:" + h.id); }
      st.alimente = alim;
    }
    this.montage.modifie = Date.now();
    this.notifier();
  }

  private casser(id: string, raison: string) {
    const e = this.eq(id);
    if (!e || e.endommage) return;
    e.endommage = raison;
    this.evenement({ de: e.nom, vers: e.nom, protocole: "Électrique", statut: "echec", resume: "Composant détruit", raison, couches: [] });
  }
  remplacer(id: string) { const e = this.eq(id); if (e) { e.endommage = null; this.modifie(); } }

  private retirerTaches(prefixe: string) { this.file = this.file.filter(t => !t.nom.startsWith(prefixe)); }

  /** Multimètre : tension d'une broche par rapport à la masse de la batterie. */
  mesurer(eqId: string, br: string): string {
    const t = this.elec.tension(eqId, br);
    const e = this.eq(eqId)!;
    if (e.type === "batterie") {
      const inv = (e.cache.polarite === "inversée") !== Boolean(e.config.connecteurRetourne);
      const vb = (3.0 + 1.2 * e.cache.charge).toFixed(2).replace(".", ",");
      return `Pointe rouge sur le fil marqué « + », noire sur le « − » : ${inv ? "−" : ""}${vb} V${inv ? " → le connecteur est INVERSÉ" : " → polarité correcte"}`;
    }
    if (e.type === "mt3608" && br === "OUT+") {
      const vin = this.elec.tension(eqId, "IN+");
      return vin && vin > 2 ? `${tensionMt3608(e.config.potentiometre).toFixed(2).replace(".", ",")} V entre OUT+ et OUT−` : "0,00 V (entrée non alimentée)";
    }
    return t === undefined ? "Rien (broche non reliée ou circuit non alimenté)" : `${t.toFixed(2).replace(".", ",")} V par rapport à la masse`;
  }

  /* ---------------------------------------------------- environnement */
  /**
   * L'air autour des capteurs. En mode manuel, les réglages de l'utilisateur
   * font foi (avec un léger bruit de mesure) ; la pluie lave toujours l'air.
   */
  air(t = this.temps): Air {
    const base = air(t);
    const e = this.montage.environnement;
    if (!e || e.mode !== "manuel") return base;
    const r = hasard(Math.floor(t / 60000) * 17);
    const lave = e.pluie ? 0.25 : 1;
    return { temperature: e.temperature + gauss(r, 0.2), humidite: Math.max(0, Math.min(100, e.humidite + gauss(r, 0.8))),
             pression: base.pression, vent: Math.max(0, e.vent + gauss(r, 0.2)), pluie: e.pluie,
             pollen: e.pollen * lave, poussiere: e.poussiere * lave };
  }

  /* ----------------------------------------------------------- nœud */
  etatNoeud(id: string): EtatNoeud {
    if (!this.noeuds.has(id)) this.noeuds.set(id, { nbReveils: 0, periodeMin: 15, session: null, devNonce: 0, prochain: null, alimente: false });
    return this.noeuds.get(id)!;
  }

  private demarrerCarte(h: Equipement) {
    const st = this.etatNoeud(h.id);
    st.nbReveils = 0; st.session = null;
    this.retirerTaches("cycle:" + h.id);
    if (h.endommage) return;
    const fl = h.config.flash;
    this.ecrireSerie(h.id, "ESP-ROM:esp32s3-20210327\nrst:0x1 (POWERON),boot:0x8 (SPI_FAST_FLASH_BOOT)");
    if (!fl) { this.ecrireSerie(h.id, "(aucun programme téléversé)"); return; }
    st.periodeMin = Number(fl.config.PERIODE_MIN_DEFAUT) || 15;
    if (fl.config.MODE_DIAGNOSTIC) {
      this.planifier(this.temps + 1500, "cycle:" + h.id, () => this.menuDiagnostic(h));
      return;
    }
    this.planifier(this.temps + 1000, "cycle:" + h.id, () => this.cycle(h));
  }

  private connexionsCapteurs(h: Equipement) {
    const c = h.config.flash.config;
    const relie = (eq: Equipement, br: string, gpio: unknown) => this.elec.relie([eq.id, br], [h.id, "GPIO" + gpio]);
    const opc = this.parType("opc").find(o => relie(o, "SCK", c.OPC_SCK) || relie(o, "SS", c.OPC_SS));
    const bme = this.parType("bme").find(b => relie(b, "SDA", c.I2C_SDA) || relie(b, "SCL", c.I2C_SCL));
    const anemo = this.parType("anemo").find(a => relie(a, "FIL1", c.ANEMO_PIN) || relie(a, "FIL2", c.ANEMO_PIN));
    const pluie = this.parType("pluie").find(p => relie(p, "AOUT", c.PLUIE_PIN));
    return { opc, bme, anemo, pluie, relie };
  }

  /** Lit le BME280 comme lireBme() : faux si le capteur ne répond pas. */
  private lireBme(h: Equipement, m: Mesure, a = this.air()): boolean {
    const { bme, relie } = this.connexionsCapteurs(h);
    const c = h.config.flash.config;
    if (!bme || bme.endommage) return false;
    const vcc = this.elec.tension(bme.id, "VCC");
    if (vcc === undefined || vcc < 1.7 || !this.elec.masseCommune(bme, "GND", h.id)) return false;
    if (!relie(bme, "SDA", c.I2C_SDA) || !relie(bme, "SCL", c.I2C_SCL)) return false;
    m.temperature = a.temperature + bme.cache.biaisT + gauss(this.rng, 0.05);
    m.humidite = Math.max(0, Math.min(100, a.humidite + gauss(this.rng, 0.5)));
    m.pression = a.pression;
    return true;
  }

  private lireBatterieMv(h: Equipement): number {
    const c = h.config.flash.config;
    const vb = this.elec.tension(h.id, "BAT+");
    if (vb === undefined || vb < 2.5) return Math.round(this.rng() * 150);
    const ctrlOk = String(c.VBAT_CTRL_ACTIF) === h.cache.ctrlActif;
    const adc = ctrlOk ? (vb * 1000) / h.cache.facteurPont : 8 + this.rng() * 10;
    return Math.round(adc * Number(c.VBAT_FACTEUR));
  }

  private lirePluieBrut(h: Equipement): number {
    const { pluie } = this.connexionsCapteurs(h);
    const c = h.config.flash.config;
    const n = Number(c.PLUIE_PIN);
    if (!ADC1.includes(n) && !(n >= 11 && n <= 20)) return 0;     // pas une entrée analogique
    if (!pluie || pluie.endommage) return Math.round(this.rng() * 4095);   // entrée en l'air
    const vcc = this.elec.tension(pluie.id, "VCC");
    if (vcc === undefined || !this.elec.masseCommune(pluie, "GND", h.id)) return Math.round(this.rng() * 4095);
    const mouille = this.air().pluie;
    const brut = (mouille ? pluie.cache.brutMouille : pluie.cache.brutSec) * (vcc / 3.3) + gauss(this.rng, 12);
    return Math.max(0, Math.min(4095, Math.round(brut)));
  }

  private pluiePct(h: Equipement, brut: number) {
    const c = h.config.flash.config;
    const p = (100 * (Number(c.PLUIE_BRUT_SEC) - brut)) / (Number(c.PLUIE_BRUT_SEC) - Number(c.PLUIE_BRUT_MOUILLE));
    return Math.round(Math.max(0, Math.min(100, p)));
  }

  /** Alimente l'OPC (GPIO OPC_ALIM à l'état haut) et lit l'histogramme. */
  private lireOpc(h: Equipement, m: Mesure, fenetreS: number): "ok" | "muet" | "crc" {
    const c = h.config.flash.config;
    const cleAlim = `${h.id}:GPIO${c.OPC_ALIM}`;
    this.gpioHaut.add(cleAlim);
    this.elec = this.analyser();
    for (const d of this.elec.dommages) this.casser(d.eq, d.raison);
    const { opc, relie } = this.connexionsCapteurs(h);
    let r: "ok" | "muet" | "crc" = "muet";
    if (opc && !opc.endommage) {
      const vcc = this.elec.tension(opc.id, "VCC") ?? 0;
      const spi = relie(opc, "SCK", c.OPC_SCK) && relie(opc, "SDO", c.OPC_MISO) && relie(opc, "SDI", c.OPC_MOSI) && relie(opc, "SS", c.OPC_SS);
      if (vcc >= 4.5 && spi && this.elec.masseCommune(opc, "GND", h.id)) {
        m.duree_s = fenetreS;
        m.debit_ml_s = 5.3 + this.rng() * 0.4;
        m.classes = comptesOpc(this.air(), m.debit_ml_s, fenetreS, this.rng);
        r = vcc < 4.7 && this.rng() < 0.6 ? "crc" : "ok";
      }
    }
    this.gpioHaut.delete(cleAlim);
    this.elec = this.analyser();
    return r;
  }

  private mesurer_(h: Equipement): Mesure {
    const c = h.config.flash.config;
    const st = this.etatNoeud(h.id);
    const m: Mesure = { classes: new Array(16).fill(0), duree_s: 0, debit_ml_s: 0, temperature: 0, humidite: 0, pression: 0,
                        vent_ms: 0, pluie: 0, batterie_mv: 0, drapeaux: 0 };
    const fenetre = Number(c.OPC_FENETRE_MS) / 1000;
    if (c.OPC_SIMULE) {
      for (let k = 0; k < 16; k++) m.classes[k] = Math.floor(this.rng() * 40) + Math.floor(4000 / ((k + 1) * (k + 1)));
      m.duree_s = fenetre; m.debit_ml_s = 5.5; m.drapeaux |= DRAP.OPC_SIMULE;
    } else {
      const r = this.lireOpc(h, m, fenetre);
      if (r === "muet") m.drapeaux |= DRAP.OPC_MUET;
      if (r === "crc") m.drapeaux |= DRAP.OPC_CRC;
    }
    // Vent : impulsions comptées pendant la fenêtre (environ 28 s avec l'OPC, 20 s en simulé).
    const { anemo } = this.connexionsCapteurs(h);
    const secondes = c.OPC_SIMULE ? fenetre : (Number(c.OPC_DEMARRAGE_MS) + Number(c.OPC_VENTILATEUR_MS)) / 1000 + fenetre;
    let impulsions = 0;
    if (anemo && !anemo.endommage) {
      const autre = this.elec.relie([anemo.id, "FIL1"], [h.id, "GPIO" + c.ANEMO_PIN]) ? "FIL2" : "FIL1";
      if (this.elec.masseCommune(anemo, autre, h.id)) impulsions = Math.round((this.air().vent / anemo.cache.msParHz) * secondes);
    }
    m.vent_ms = secondes > 0 ? (impulsions / secondes) * Number(c.ANEMO_MS_PAR_HZ) : 0;
    if (!this.lireBme(h, m)) m.drapeaux |= DRAP.BME_MUET;
    const brut = this.lirePluieBrut(h);
    this.ecrireSerie(h.id, `Pluie, valeur brute : ${brut}`);
    m.pluie = this.pluiePct(h, brut);
    m.batterie_mv = this.lireBatterieMv(h);
    if (m.batterie_mv < Number(c.BATTERIE_FAIBLE_MV)) m.drapeaux |= DRAP.BATTERIE_FAIBLE;
    if (st.nbReveils === 1) m.drapeaux |= DRAP.REDEMARRAGE;
    return m;
  }

  private ligneMesure(m: Mesure) {
    return `Mesure : T=${f1(m.temperature)} HR=${f1(m.humidite, 0)} P=${f1(m.pression, 0)} vent=${f1(m.vent_ms)} pluie=${m.pluie} bat=${m.batterie_mv} drap=0x${m.drapeaux.toString(16).padStart(2, "0").toUpperCase()}`;
  }

  /** Un réveil du nœud, comme setup() du programme. */
  private cycle(h: Equipement) {
    if (!this.elec.heltecAlimentee(h.id) || h.endommage || !h.config.flash) return;
    const st = this.etatNoeud(h.id);
    const debut = this.temps;
    st.nbReveils++;
    const m = this.mesurer_(h);
    const c = h.config.flash.config;
    const dureeMesure = c.OPC_SIMULE ? Number(c.OPC_FENETRE_MS) : Number(c.OPC_DEMARRAGE_MS) + Number(c.OPC_VENTILATEUR_MS) + 2 * Number(c.OPC_FENETRE_MS);
    const trame = encoderTrame(m);
    this.planifier(this.temps + Math.min(dureeMesure, 30000), "cycle:" + h.id, () => {
      this.ecrireSerie(h.id, this.ligneMesure(m));
      if (!st.session) this.adherer(h, trame, debut, 0);
      else this.envoyer(h, trame, debut);
    });
  }

  private dormir(h: Equipement, debut: number, sf: FacteurEtalement) {
    const st = this.etatNoeud(h.id);
    const ecoule = Math.floor((this.temps - debut) / 1000);
    const attente = st.periodeMin * 60 > ecoule ? st.periodeMin * 60 - ecoule : 60;
    const minimum = Math.ceil((tempsAntenne(62, sf) * 99) / 1000);
    const s = Math.max(attente, minimum);
    this.ecrireSerie(h.id, `Sommeil ${s} s`);
    st.prochain = this.temps + s * 1000;
    this.planifier(st.prochain, "cycle:" + h.id, () => this.cycle(h));
  }

  /* ---------------------------------------------------- radio montante */
  private antenneDe(eqId: string, br: string) {
    const c = this.montage.cables.find(c => (c.a.eq === eqId && c.a.br === br) || (c.b.eq === eqId && c.b.br === br));
    if (!c) return null;
    const autre = c.a.eq === eqId ? c.b : c.a;
    const e = this.eq(autre.eq);
    return e?.type === "antenne" ? e : null;
  }

  private distance(a: Equipement, b: Equipement) { return Math.hypot(a.x - b.x, a.y - b.y) * this.montage.echelle; }

  /** La passerelle entend-elle le nœud ? Renvoie la meilleure passerelle et la réception. */
  private ecouter(h: Equipement, sf: FacteurEtalement, sens: "montant" | "descendant" = "montant") {
    const antN = this.antenneDe(h.id, "ANT");
    const resultats = this.parType("passerelle").map(p => {
      if (!p.config.alimentee) return { p, recue: false, raison: "passerelle non alimentée", rssi: 0, snr: 0 };
      if (p.config.frequence !== "EU868") return { p, recue: false, raison: `passerelle réglée en ${p.config.frequence}, le nœud émet en EU868`, rssi: 0, snr: 0 };
      const antP = this.antenneDe(p.id, "ANT");
      const masquage = gauss(hasard(p.id.length * 97 + h.id.length * 13 + Math.floor(this.temps / 60000)), 3);
      const r = recevoir({ distanceM: this.distance(h, p), masquage, sf, antenneEmetteur: gainAntenne(sens === "montant" ? antN?.config as any : antP?.config as any),
                           antenneRecepteur: gainAntenne(sens === "montant" ? antP?.config as any : antN?.config as any) });
      const raison = r.raison ? r.raison + (!antN ? " (aucune antenne sur le nœud)" : !antP ? " (aucune antenne sur la passerelle)" : "") : undefined;
      return { p, ...r, raison };
    });
    return resultats.sort((a, b) => Number(b.recue) - Number(a.recue) || b.rssi - a.rssi)[0];
  }

  private coucheRadio(sf: FacteurEtalement, rssi?: number, snr?: number, octets = 62): Couche {
    return { nom: "Radio LoRa (couche physique)", champs: [["Fréquence", "868,1 MHz (EU868)"], ["Facteur d'étalement", `SF${sf}, 125 kHz`],
      ["Puissance", "14 dBm"], ["Temps d'antenne", `${tempsAntenne(octets, sf)} ms`], ...(rssi !== undefined ? [["RSSI reçu", `${rssi} dBm`], ["SNR", `${snr} dB`]] as [string, string][] : [])] };
  }

  private adherer(h: Equipement, trame: number[], debut: number, essai: number) {
    const st = this.etatNoeud(h.id);
    const c = h.config.flash.config;
    const devEui = String(c.CLE_DEV_EUI), sf: FacteurEtalement = 12;
    st.devNonce++;
    const r = this.ecouter(h, sf);
    const ev = this.evenement({
      de: h.nom, vers: r?.p.nom ?? "(aucune passerelle)", protocole: "LoRa", resume: "Demande d'adhésion (JoinRequest)",
      statut: r?.recue ? "ok" : "echec", raison: r ? r.raison : "aucune passerelle dans le montage",
      couches: [this.coucheRadio(sf, r?.rssi, r?.snr, 23),
        { nom: "LoRaWAN (MAC)", champs: [["Type", "JoinRequest"], ["JoinEUI", String(c.CLE_JOIN_EUI)], ["DevEUI", devEui], ["DevNonce", String(st.devNonce)], ["Version", "LoRaWAN 1.0.4 (nwkKey = NULL)"]] }],
    });
    const echec = () => {
      this.ecrireSerie(h.id, "Adhésion refusée (-1116), nouvel essai");
      if (essai < 2) this.planifier(this.temps + 16000, "cycle:" + h.id, () => this.adherer(h, trame, debut, essai + 1));
      else this.planifier(this.temps + 16000, "cycle:" + h.id, () => {
        this.ecrireSerie(h.id, "Pas de réseau : nouvel essai au prochain réveil");
        st.session = null;
        this.dormir(h, debut, 12);
      });
    };
    if (!r?.recue) { this.planifier(this.temps + 6000, "cycle:" + h.id, echec); return; }
    this.versServeur(r.p, { type: "join", devEui, rssi: r.rssi, snr: r.snr, sf, evOrigine: ev.id }, accepte => {
      if (!accepte) { this.planifier(this.temps + 6000, "cycle:" + h.id, echec); return; }
      // Accept de la passerelle vers le nœud (5 s après la demande).
      const rd = this.ecouter(h, sf, "descendant");
      const ok = rd?.recue && rd.p.id === r.p.id;
      this.evenement({ t: this.temps + 5000, de: r.p.nom, vers: h.nom, protocole: "LoRa", resume: "Acceptation (JoinAccept)",
        statut: ok ? "ok" : "echec", raison: ok ? undefined : rd?.raison ?? "le nœud n'entend pas la passerelle",
        couches: [this.coucheRadio(sf, rd?.rssi, rd?.snr, 33), { nom: "LoRaWAN (MAC)", champs: [["Type", "JoinAccept"], ["DevAddr", accepte.devAddr]] }] });
      if (!ok) { this.planifier(this.temps + 6000, "cycle:" + h.id, echec); return; }
      st.session = { devAddr: accepte.devAddr, fCnt: 0, sf };
      this.planifier(this.temps + 6000, "cycle:" + h.id, () => this.envoyer(h, trame, debut));
    });
  }

  private envoyer(h: Equipement, trame: number[], debut: number) {
    const st = this.etatNoeud(h.id);
    const s = st.session!;
    s.fCnt++;
    const c = h.config.flash.config;
    const devEui = String(c.CLE_DEV_EUI);
    // Sans antenne, l'étage radio peut se détruire en émettant.
    if (!this.antenneDe(h.id, "ANT") && this.rng() < 0.08)
      this.casser(h.id, "Étage radio détruit : la carte a émis sans antenne. Toujours visser l'antenne avant la mise sous tension.");
    if (h.endommage) { this.ecrireSerie(h.id, "Envoi en échec (-5)"); this.dormir(h, debut, s.sf); return; }
    const r = this.ecouter(h, s.sf);
    const ev = this.evenement({
      de: h.nom, vers: r?.p.nom ?? "(aucune passerelle)", protocole: "LoRa", resume: `Trame de mesure n° ${s.fCnt} (port 1, 49 octets)`,
      statut: r?.recue ? "ok" : "echec", raison: r ? r.raison : "aucune passerelle dans le montage",
      couches: [this.coucheRadio(s.sf, r?.rssi, r?.snr),
        { nom: "LoRaWAN (MAC)", champs: [["Type", "UnconfirmedDataUp"], ["DevAddr", s.devAddr], ["FCnt", String(s.fCnt)], ["FPort", "1"], ["MIC", "calculé avec la clé de session"]] },
        { nom: "Données (49 octets, chiffrées en AES-128)", champs: [["Contenu en clair", enHex(trame)]] }],
    });
    // Le nœud n'attend pas d'accusé : une trame perdue ne se voit pas sur le moniteur série.
    if (r?.recue) {
      this.versServeur(r.p, { type: "up", devEui, devAddr: s.devAddr, fCnt: s.fCnt, trame, rssi: r.rssi, snr: r.snr, sf: s.sf, evOrigine: ev.id },
        reponse => {
          if (!reponse) return;
          const rd = this.ecouter(h, s.sf, "descendant");
          if (!rd?.recue) return;
          if (reponse.sf && reponse.sf !== s.sf) {
            this.evenement({ de: r.p.nom, vers: h.nom, protocole: "LoRa", resume: `Commande ADR : passer en SF${reponse.sf}`, statut: "ok",
              couches: [this.coucheRadio(s.sf, rd.rssi, rd.snr, 17), { nom: "LoRaWAN (MAC)", champs: [["Commande", "LinkADRReq"], ["Nouveau débit", `SF${reponse.sf}`]] }] });
            s.sf = reponse.sf;
          }
          if (reponse.commande) this.appliquerCommande(h, reponse.commande);
        });
    }
    this.ecrireSerie(h.id, "(LED : 2 éclats)");
    this.planifier(this.temps + 3000, "cycle:" + h.id, () => this.dormir(h, debut, s.sf));
  }

  private appliquerCommande(h: Equipement, octets: number[]) {
    const st = this.etatNoeud(h.id);
    if (octets[0] === 0x01 && octets[1] >= 5 && octets[1] <= 240) { st.periodeMin = octets[1]; this.ecrireSerie(h.id, `Nouvelle période : ${octets[1]} min`); }
    else if (octets[0] === 0x03) { this.ecrireSerie(h.id, "Redémarrage demandé par le serveur"); this.demarrerCarte(h); }
  }

  /* ------------------------------------------- passerelle -> serveur */
  private cheminServeur(p: Equipement): { serveur?: Equipement; raison?: string; port: string } {
    const w = wifi(this.montage, p, this.dhcp);
    const basic = p.config.protocole === "Basic Station";
    const port = basic ? "3001/tcp" : "1700/udp";
    if (!w.connecte) return { raison: `la passerelle n'est pas sur le Wi-Fi : ${w.raison}`, port };
    let adresse = String(p.config.serveur || "").trim();
    let numero = Number(p.config.portMontant);
    if (basic) { const m = adresse.match(/^wss?:\/\/([\d.]+):(\d+)/); if (!m) return { raison: `adresse Basic Station invalide (« ${adresse} », attendu ws://IP:3001)`, port }; adresse = m[1]; numero = Number(m[2]); }
    if (!adresse) return { raison: "aucune adresse de serveur saisie dans la passerelle", port };
    const serveur = this.parType("serveur").find(s => wifi(this.montage, s, this.dhcp).ip === adresse);
    if (!serveur) return { raison: `aucun appareil ne répond à l'adresse ${adresse} sur le réseau`, port };
    if (numero !== (basic ? 3001 : 1700)) return { serveur, raison: `port ${numero} : le pont de passerelle écoute sur le port ${basic ? 3001 : 1700}`, port };
    if (!serveur.config.pareFeu[port]) return { serveur, raison: `le pare-feu du serveur bloque le port ${port}`, port };
    if (this.pile.get(serveur.id) !== "lancee") return { serveur, raison: "la pile du serveur n'est pas démarrée", port };
    return { serveur, port };
  }

  private versServeur(p: Equipement, pdu: any, rappel: (reponse: any) => void) {
    const ch = this.cheminServeur(p);
    const ipS = ch.serveur ? wifi(this.montage, ch.serveur, this.dhcp).ip : String(p.config.serveur);
    const evUdp = this.evenement({ t: this.temps + 80, de: p.nom, vers: ch.serveur?.nom ?? String(p.config.serveur || "?"),
      protocole: p.config.protocole === "Basic Station" ? "WebSocket" : "UDP", resume: "Relais de la trame vers le serveur (Wi-Fi)",
      statut: ch.raison ? "echec" : "ok", raison: ch.raison,
      couches: [{ nom: "IP", champs: [["Source", wifi(this.montage, p, this.dhcp).ip ?? "?"], ["Destination", ipS ?? "?"]] },
        { nom: p.config.protocole === "Basic Station" ? "WebSocket" : "UDP", champs: [["Port de destination", ch.port.split("/")[0]]] },
        { nom: "Paquet Semtech (PUSH_DATA)", champs: [["Passerelle (EUI)", p.cache.eui], ["datr", `SF${pdu.sf}BW125`], ["rssi", String(pdu.rssi)], ["lsnr", String(pdu.snr)],
          ["data (base64)", pdu.trame ? enBase64(pdu.trame) : "(demande d'adhésion)"]] }] });
    if (ch.raison) { rappel(null); return; }
    this.planifier(this.temps + 120, "réseau", () => this.chirpstack(ch.serveur!, p, pdu, evUdp.id, rappel));
  }

  /* -------------------------------------------------------- ChirpStack */
  private trouverAppareil(cs: any, devEui: string): { app: any; ap: AppareilChirpStack; profil?: ProfilChirpStack } | null {
    for (const app of cs.applications) for (const ap of app.appareils)
      if (normHex(ap.devEui) === normHex(devEui)) return { app, ap, profil: cs.profils.find((x: ProfilChirpStack) => x.nom === ap.profil) };
    return null;
  }
  private csEv(devEui: string, e: EvenementChirpStack) {
    const k = normHex(devEui);
    const l = this.csEvenements.get(k) ?? this.csEvenements.set(k, []).get(k)!;
    l.unshift(e);
    if (l.length > 100) l.length = 100;
  }

  private chirpstack(serveur: Equipement, p: Equipement, pdu: any, _evId: number, rappel: (r: any) => void) {
    const cs = serveur.config.chirpstack;
    const refus = (raison: string, detail = raison) => {
      this.csJournal.unshift(`${this.heure()} ${detail}`);
      this.evenement({ de: p.nom, vers: "ChirpStack", protocole: "ChirpStack", resume: pdu.type === "join" ? "Traitement de l'adhésion" : "Traitement de la trame", statut: "echec", raison, couches: [] });
      rappel(null);
    };
    if (!cs.passerelles.some((g: any) => normHex(g.eui) === normHex(p.cache.eui)))
      return refus(`passerelle ${p.cache.eui} inconnue : la déclarer dans ChirpStack (Gateways)`, `WARN passerelle inconnue, trame ignorée (gateway_id=${p.cache.eui.toLowerCase()})`);
    const t = this.trouverAppareil(cs, pdu.devEui);
    if (pdu.type === "join") {
      if (!t) return refus(`aucun appareil avec le DevEUI ${pdu.devEui} dans ChirpStack`, `WARN demande d'adhésion d'un appareil inconnu (dev_eui=${pdu.devEui.toLowerCase()})`);
      const { ap, profil } = t;
      if (!profil) return refus(`l'appareil « ${ap.nom} » n'a pas de profil valide`);
      if (profil.region !== "EU868") return refus(`profil en ${profil.region} : le nœud émet en EU868`);
      if (!profil.otaa) return refus("le profil n'accepte pas l'adhésion OTAA (case « Device supports OTAA »)");
      const cle = normHex(ap.appKey), cleNoeud = hexOctets(this.cleNoeud(pdu.devEui) ?? []);
      if (profil.mac === "LoRaWAN 1.1.0") { this.csEv(ap.devEui, { t: this.temps, type: "log", detail: "ERROR join-request : MIC invalide" }); return refus("MIC invalide : le profil est en LoRaWAN 1.1.0, le nœud en 1.0.4 (nwkKey = NULL)"); }
      if (!cle || cle !== cleNoeud) { this.csEv(ap.devEui, { t: this.temps, type: "log", detail: "ERROR join-request : MIC invalide" }); return refus("MIC invalide : l'AppKey du nœud (config.h) ne correspond pas à celle de ChirpStack"); }
      const devAddr = "01" + normHex(pdu.devEui).slice(-6);
      this.sessions.set(normHex(pdu.devEui), { devEui: pdu.devEui, devAddr, fCntUp: 0, nbUp: 0, sf: pdu.sf, snrs: [] });
      this.csEv(ap.devEui, { t: this.temps, type: "join", detail: `DevAddr ${devAddr}` });
      this.evenement({ de: p.nom, vers: "ChirpStack", protocole: "ChirpStack", resume: "Adhésion acceptée", statut: "ok",
        couches: [{ nom: "Contrôles", champs: [["Passerelle", "connue"], ["Appareil", ap.nom], ["Profil", `${profil.nom} (${profil.mac})`], ["MIC", "correct (AppKey)"], ["DevAddr attribuée", devAddr]] }] });
      // L'acceptation repart vers la passerelle par le port descendant.
      if (p.config.protocole === "Semtech UDP" && Number(p.config.portDescendant) !== 1700)
        return refus(`port descendant ${p.config.portDescendant} : le serveur ne peut pas renvoyer l'acceptation (port 1700 attendu)`);
      this.planifier(this.temps + 100, "réseau", () => rappel({ devAddr }));
      return;
    }
    // Trame de données.
    const s = this.sessions.get(normHex(pdu.devEui));
    if (!t || !s || s.devAddr !== pdu.devAddr) return refus("DevAddr inconnue : le nœud doit adhérer à nouveau", `WARN trame d'une DevAddr inconnue (${pdu.devAddr})`);
    if (pdu.fCnt <= s.fCntUp) return refus(`compteur de trame ${pdu.fCnt} déjà reçu (rejeu ?)`);
    s.fCntUp = pdu.fCnt; s.nbUp++; s.snrs.push(pdu.snr);
    const { ap, app, profil } = t;
    // Décodage par le codec du profil : le code tel qu'il a été collé, exécuté tel quel.
    let objet: any, erreurCodec: string | undefined;
    if (profil?.codec?.trim()) {
      try {
        const decode = new Function(profil.codec + "\n;return typeof decodeUplink === 'function' ? decodeUplink : null;")();
        if (!decode) erreurCodec = "le codec ne définit pas la fonction decodeUplink";
        else { const r = decode({ bytes: pdu.trame, fPort: 1, variables: {} }); if (r?.errors) erreurCodec = r.errors.join(", "); else objet = r?.data; }
      } catch (e: any) { erreurCodec = "erreur JavaScript dans le codec : " + e.message; }
    }
    const evenement = {
      deduplicationId: crypto.randomUUID(), time: this.heure(),
      deviceInfo: { tenantName: "ChirpStack", applicationId: app.id, applicationName: app.nom, deviceProfileName: profil?.nom, deviceName: ap.nom, devEui: normHex(ap.devEui).toLowerCase() },
      devAddr: s.devAddr.toLowerCase(), adr: true, dr: 12 - s.sf, fCnt: pdu.fCnt, fPort: 1, confirmed: false,
      data: enBase64(pdu.trame), ...(objet ? { object: objet } : {}),
      rxInfo: [{ gatewayId: p.cache.eui.toLowerCase(), rssi: pdu.rssi, snr: pdu.snr }],
      txInfo: { frequency: 868100000, modulation: { lora: { bandwidth: 125000, spreadingFactor: s.sf, codeRate: "CR_4_5" } } },
    };
    this.csEv(ap.devEui, { t: this.temps, type: "up", detail: `FCnt ${pdu.fCnt}, SF${s.sf}, RSSI ${pdu.rssi} dBm`, objet, json: evenement });
    if (erreurCodec) this.csEv(ap.devEui, { t: this.temps, type: "log", detail: "ERROR codec : " + erreurCodec });
    this.evenement({ de: p.nom, vers: "ChirpStack", protocole: "ChirpStack", resume: objet ? "Trame décodée" : "Trame reçue, non décodée",
      statut: objet ? "ok" : "echec", raison: objet ? undefined : erreurCodec ?? "aucun codec dans le profil d'appareil (onglet Codec)",
      couches: [{ nom: "Contrôles", champs: [["Passerelle", "connue"], ["Appareil", ap.nom], ["MIC", "correct"], ["Compteur", String(pdu.fCnt)]] },
        { nom: "Décodage (codec du profil)", champs: objet ? Object.entries(objet).slice(0, 14).map(([k, v]) => [k, JSON.stringify(v)]) : [["object", "absent"]] }] });
    this.relaisReel?.(evenement);
    this.planifier(this.temps + 30, "réseau", () => this.publierMqtt(serveur, evenement));
    // Réponse descendante : ADR et commandes en file d'attente.
    let sf: FacteurEtalement | undefined;
    if (s.nbUp >= 3) { const nv = sfAdr(Math.min(...s.snrs.slice(-5))); if (nv !== s.sf) { sf = nv; s.sf = nv; } }
    const cmd = ap.file?.shift();
    const commande = cmd ? (cmd.commande === "periode" ? [0x01, Number(cmd.minutes)] : [0x03, 0x00]) : undefined;
    rappel(sf || commande ? { sf, commande } : null);
  }

  /** AppKey réellement programmée dans le nœud qui porte ce DevEUI. */
  private cleNoeud(devEui: string): number[] | null {
    const h = this.parType("heltec").find(x => x.config.flash && normHex(String(x.config.flash.config.CLE_DEV_EUI)) === normHex(devEui));
    return h ? (h.config.flash.config.CLE_APP_KEY as number[]) : null;
  }

  /* ---------------------------------------- Mosquitto, Node-RED, base */
  private publierMqtt(serveur: Equipement, evenement: any) {
    const sujet = `application/${evenement.deviceInfo.applicationId}/device/${evenement.deviceInfo.devEui}/event/up`;
    const lancee = this.pile.get(serveur.id) === "lancee";
    this.mqtt.unshift({ t: this.temps, sujet, taille: JSON.stringify(evenement).length });
    if (this.mqtt.length > 100) this.mqtt.length = 100;
    this.evenement({ de: "ChirpStack", vers: "Mosquitto", protocole: "MQTT", resume: "Publication de la trame décodée", statut: lancee ? "ok" : "echec",
      raison: lancee ? undefined : "Mosquitto arrêté",
      couches: [{ nom: "MQTT (PUBLISH)", champs: [["Sujet", sujet], ["QoS", "0"], ["Taille", `${JSON.stringify(evenement).length} octets`]] },
        { nom: "Contenu (JSON)", champs: [["deviceName", evenement.deviceInfo.deviceName], ["fCnt", String(evenement.fCnt)], ["object", evenement.object ? "présent" : "ABSENT"]] }] });
    if (!lancee) return;
    this.planifier(this.temps + 20, "réseau", () => this.nodeRed(serveur, { payload: evenement }));
  }

  /** Exécute un bloc « function » du vrai flux Node-RED. */
  private bloc(id: string, msg: any): any {
    const code = PROJET.fonctionsNodeRed[id];
    const f = new Function("msg", "node", "flow", code);
    return f(msg, { warn: (t: string) => this.debugNodeRed.unshift({ t: this.temps, nom: id, texte: "AVERTISSEMENT " + t }) },
      { get: (k: string) => this.flowNodeRed[k], set: (k: string, v: unknown) => { this.flowNodeRed[k] = v; } });
  }

  private nodeRed(_serveur: Equipement, msg: any) {
    const debug = (nom: string, texte: string) => { this.debugNodeRed.unshift({ t: this.temps, nom, texte }); if (this.debugNodeRed.length > 200) this.debugNodeRed.length = 200; };
    const appareil: string | undefined = msg.payload?.deviceInfo?.deviceName;
    const r = this.bloc("controler", structuredClone(msg));
    if (!r) { debug("contrôler", "trame ignorée (autre port)"); return; }
    const [ok, anomalie] = r;
    if (anomalie) {
      this.base.insererAnomalie(anomalie.params, this.heure());
      debug("enregistrer l'anomalie", `${anomalie.params[1]} : ${anomalie.params[2]}`);
      this.evenement({ de: "Node-RED", vers: "PostgreSQL", protocole: "SQL", resume: `Anomalie « ${anomalie.params[1]} »`, statut: "echec", raison: anomalie.params[2], appareil,
        couches: [{ nom: "Node-RED « contrôler »", champs: [["Sortie", "2 (rejet)"], ["Type", anomalie.params[1]], ["Détail", anomalie.params[2]]] },
          { nom: "SQL", champs: [["Requête", "INSERT INTO anomalies (dev_eui, type, detail) VALUES ($1, $2, $3)"]] }] });
      return;
    }
    const mis = this.bloc("mettre-en-forme", ok);
    const ins = this.base.insererMesure(mis.params);
    debug("mesure enregistrée", ins ? `ligne ${ins.id} : ${mis.params[1]} ${mis.params[7]?.toFixed?.(1) ?? "–"} °C` : "déjà enregistrée (doublon d'horodatage)");
    this.evenement({ de: "Node-RED", vers: "PostgreSQL", protocole: "SQL", resume: "Mesure enregistrée", statut: "ok", appareil,
      couches: [{ nom: "Node-RED « contrôler »", champs: [["Sortie", "1 (acceptée)"]] },
        { nom: "Node-RED « mettre en forme »", champs: [["Concentration ≥ 10 µm", mis.params[4] ? `${mis.params[4].slice(13).reduce((a: number, b: number) => a + b, 0)} /m³` : "–"], ["RSSI retenu", String(mis.params[14])]] },
        { nom: "SQL", champs: [["Requête", "INSERT INTO mesures (dev_eui, horodatage, comptages, concentrations, …) VALUES ($1 … $18)"], ["Ligne", String(ins?.id ?? "–")]] }] });
    const [defauts] = this.bloc("etat-capteurs", mis);
    for (const d of defauts) { this.base.insererAnomalie(d.params, this.heure()); debug("défauts signalés", `${d.params[1]} : ${d.params[2]}`); }
  }

  private silences() {
    for (const s of this.parType("serveur")) if (this.pile.get(s.id) === "lancee") this.base.noterSilences(this.temps, this.heure());
    this.planifier(this.temps + 300e3, "surveillance des silences", () => this.silences());
  }

  private statsPasserelles() {
    for (const p of this.parType("passerelle")) {
      const ch = this.cheminServeur(p);
      if (!ch.raison && ch.serveur) {
        const cs = ch.serveur.config.chirpstack;
        if (cs.passerelles.some((g: any) => normHex(g.eui) === normHex(p.cache.eui))) this.csPasserelles.set(normHex(p.cache.eui), this.temps);
      }
    }
    this.planifier(this.temps + 30e3, "statistiques des passerelles", () => this.statsPasserelles());
  }
  derniereVuePasserelle(eui: string) { return this.csPasserelles.get(normHex(eui)); }

  /* ------------------------------------------------ actions : serveur */
  etatPile(id: string) { return this.pile.get(id) ?? "arretee"; }

  /** Comme demarrer.sh : contrôles des prérequis, puis démarrage des services. */
  lancerPile(id: string) {
    const s = this.eq(id)!;
    const c = s.config;
    const ecrire = (t: string) => this.console(id, t);
    ecrire("> ./demarrer.sh");
    if (!c.projetCopie) { ecrire("bash: ./demarrer.sh: Aucun fichier ou dossier de ce type"); return this.notifier(); }
    const absente = !c.docker ? "docker" : !c.node ? "node" : !c.python ? "python3" : "";
    if (absente) { ecrire(`Commande absente : ${absente} (voir les prérequis en tête du script)`); ecrire("Prérequis : sudo apt install docker.io docker-compose-v2 nodejs npm python3-venv"); return this.notifier(); }
    if (!c.serviceDocker) { ecrire("Docker ne répond pas : sudo systemctl start docker"); return this.notifier(); }
    this.pile.set(id, "demarrage");
    ecrire("== Démarrage des bases et de Mosquitto");
    this.planifier(this.temps + 20e3, "pile:" + id, () => {
      ecrire("== Démarrage de ChirpStack et de Grafana");
      ecrire("== Node-RED");
    });
    this.planifier(this.temps + 45e3, "pile:" + id, () => {
      this.pile.set(id, "lancee");
      const ip = wifi(this.montage, s, this.dhcp).ip ?? "localhost";
      ecrire("CagPoY est démarré.");
      for (const k of ["chirpstack", "grafana", "nodered"] as const) ecrire(`  ${SERVICES[k].nom.padEnd(11)} http://${ip}:${SERVICES[k].port}`);
      this.notifier();
    });
    this.notifier();
  }
  arreterPile(id: string) { this.pile.set(id, "arretee"); this.console(id, "> ./demarrer.sh arreter\nConteneurs arrêtés, données gardées."); this.retirerTaches("pile:" + id); this.notifier(); }

  /** Redémarrage du PC : sans adresse fixe ni réservation, le DHCP peut en donner une autre. */
  redemarrerServeur(id: string) {
    const s = this.eq(id)!;
    this.pile.set(id, "arretee");
    this.retirerTaches("pile:" + id);
    this.dhcp.oublier(s.cache.mac);
    this.console(id, "--- redémarrage de l'ordinateur ---");
    this.notifier();
  }

  /* ---------------------------------------- actions : programmation */
  /** Compile et téléverse config.h dans la carte, avec les messages de l'outil Arduino. */
  televerser(heltecId: string): { ok: boolean; journal: string[] } {
    const h = this.eq(heltecId)!;
    const j: string[] = [];
    const cable = this.montage.cables.find(c => (c.a.eq === heltecId && c.a.br === "USB") || (c.b.eq === heltecId && c.b.br === "USB"));
    const pc = cable ? this.eq(cable.a.eq === heltecId ? cable.b.eq : cable.a.eq) : undefined;
    const fin = (ok: boolean) => { this.notifier(); return { ok, journal: j }; };
    if (!pc || pc.type !== "pcprog") { j.push("Aucun port série : relier la carte au poste de programmation par un câble USB."); return fin(false); }
    const c = pc.config;
    if (!c.ide) { j.push("L'outil Arduino n'est pas installé sur ce poste."); return fin(false); }
    if (!c.pilote) { j.push("Error opening serial port '/dev/ttyUSB0': Permission denied", "Ajouter l'utilisateur au groupe dialout : sudo usermod -aG dialout $USER, puis se reconnecter."); return fin(false); }
    if (!c.carte) { j.push("Aucune carte sélectionnée (Outils → Carte)."); return fin(false); }
    if (!c.paquetHeltec && c.carte.startsWith("Heltec")) { j.push("Error during build: Platform 'Heltec-esp32:esp32' not found: platform not installed"); return fin(false); }
    if (!c.radiolib) { j.push("cagpoy-noeud.ino:22:10: fatal error: RadioLib.h: No such file or directory", "compilation terminated.", "Error during build: exit status 1"); return fin(false); }
    if (!c.bme) { j.push("cagpoy-noeud.ino:26:10: fatal error: Adafruit_BME280.h: No such file or directory", "compilation terminated.", "Error during build: exit status 1"); return fin(false); }
    if (c.radiolib.startsWith("8")) {
      j.push("Plusieurs bibliothèques trouvées pour « RadioLib.h » : utilisée RadioLib 8.0.0",
        "error: les fonctions LoRaWAN de RadioLib 8 ne correspondent plus à celles du programme (écrit pour RadioLib 7.x)",
        "Error during build: exit status 1", "(Message simplifié par le simulateur ; installer RadioLib 7.8.1.)");
      return fin(false);
    }
    j.push("Le croquis utilise 445586 octets (13%) de l'espace de stockage de programmes. Le maximum est de 3342336 octets.");
    if (!c.carte.includes("V3") && c.carte !== "") {
      j.push("Connecting....", "A fatal error occurred: This chip is ESP32-S3 not ESP32. Wrong --chip argument?", "Failed uploading: uploading error: exit status 2");
      return fin(false);
    }
    j.push("esptool.py v4.8.1", "Chip is ESP32-S3 (QFN56) (revision v0.2)", "Writing at 0x00010000... (100 %)", "Hash of data verified.", "Hard resetting via RTS pin...");
    if (!c.carte.includes("stick_lite")) j.push("(La carte choisie n'est pas exactement la Wireless Stick Lite V3 : le programme fonctionne, car il fixe lui-même ses broches.)");
    h.config.flash = { config: structuredClone(h.config.source), carte: c.carte, le: this.temps };
    this.etatNoeud(h.id).alimente = false;     // le téléversement redémarre la carte
    this.modifie();
    return fin(true);
  }

  /* ---------------------------------------------- mode diagnostic */
  private menuDiagnostic(h: Equipement) {
    this.ecrireSerie(h.id, "\n=== CagPoY : diagnostic du nœud ===\nl  LED d'état            i  recherche I2C\nb  BME280                v  batterie\np  pluie (10 lectures)   a  anémomètre (10 s)\n5  5 V de l'OPC 15 s     o  OPC-R2 complet\nr  radio SX1262          m  cycle de mesure complet\nh  ce menu");
  }

  /** Une touche tapée dans le moniteur série en mode diagnostic. */
  toucheDiagnostic(id: string, touche: string) {
    const h = this.eq(id)!;
    const fl = h.config.flash;
    this.ecrireSerie(id, "> " + touche);
    if (!this.elec.heltecAlimentee(id) || h.endommage || !fl) { this.ecrireSerie(id, "(la carte ne répond pas)"); return this.notifier(); }
    if (!fl.config.MODE_DIAGNOSTIC) { this.ecrireSerie(id, "(le programme n'est pas en mode diagnostic : MODE_DIAGNOSTIC vaut 0)"); return this.notifier(); }
    const c = fl.config;
    const e = (t: string) => this.ecrireSerie(id, t);
    switch (touche) {
      case "l": e("LED : 5 éclats"); break;
      case "i": {
        const { bme, relie } = this.connexionsCapteurs(h);
        const ok = bme && !bme.endommage && (this.elec.tension(bme.id, "VCC") ?? 0) >= 1.7 && relie(bme, "SDA", c.I2C_SDA) && relie(bme, "SCL", c.I2C_SCL) && this.elec.masseCommune(bme, "GND", id);
        if (ok) e(`I2C : appareil en ${bme!.cache.adresse}`);
        e(`I2C : ${ok ? 1 : 0} appareil(s) ; le BME280 doit répondre en 0x76 ou 0x77`);
        break;
      }
      case "b": {
        const m = { temperature: 0, humidite: 0, pression: 0 } as Mesure;
        if (this.lireBme(h, m)) e(`BME280 : ${m.temperature.toFixed(2)} °C, ${m.humidite.toFixed(1)} %, ${m.pression.toFixed(1)} hPa`);
        else e("BME280 : PAS DE RÉPONSE (câblage SDA 41 / SCL 42, alimentation 3V3)");
        break;
      }
      case "v": e(`Batterie : ${this.lireBatterieMv(h)} mV (comparer au multimètre)`); break;
      case "p": for (let i = 0; i < 10; i++) e(`Pluie, valeur brute : ${this.lirePluieBrut(h)}`); break;
      case "a": {
        e("Anémomètre : faire tourner les godets pendant 10 s...");
        const { anemo } = this.connexionsCapteurs(h);
        let n = 0;
        if (anemo && !anemo.endommage) {
          const autre = this.elec.relie([anemo.id, "FIL1"], [id, "GPIO" + c.ANEMO_PIN]) ? "FIL2" : "FIL1";
          if (this.elec.masseCommune(anemo, autre, id)) n = Math.round((Math.max(this.air().vent, 1.5) / anemo.cache.msParHz) * 10);
        }
        e(`Anémomètre : ${n} impulsions, soit ${((n / 10) * Number(c.ANEMO_MS_PAR_HZ)).toFixed(2)} m/s`);
        break;
      }
      case "5": {
        e("5 V de l'OPC ALLUMÉ pendant 15 s : mesurer au multimètre (attendu 5,0 V)");
        this.gpioHaut.add(`${id}:GPIO${c.OPC_ALIM}`);
        this.elec = this.analyser();
        for (const d of this.elec.dommages) this.casser(d.eq, d.raison);
        const { opc } = this.connexionsCapteurs(h);
        const inter = this.parType("inter")[0];
        const v = opc ? this.elec.tension(opc.id, "VCC") : inter ? this.elec.tension(inter.id, "OUT") : undefined;
        e(`(multimètre sur l'alimentation de l'OPC : ${v === undefined ? "0,00" : v.toFixed(2).replace(".", ",")} V)`);
        this.gpioHaut.delete(`${id}:GPIO${c.OPC_ALIM}`);
        this.elec = this.analyser();
        e("5 V de l'OPC COUPÉ : la mesure doit retomber à 0 V");
        break;
      }
      case "o": {
        e("OPC-R2 : mise sous tension...");
        const m = { classes: new Array(16).fill(0) } as Mesure;
        const r = this.lireOpc(h, m, 10);
        e(`OPC-R2 : réponse à la commande de marche : ${r === "muet" ? "NON" : "OUI (0xF3)"}`);
        if (r !== "muet") {
          e("OPC-R2 : ventilateur en marche ? (on doit l'entendre) ; comptage 10 s...");
          e(`OPC-R2 : durée ${m.duree_s.toFixed(2)} s, débit ${m.debit_ml_s.toFixed(2)} mL/s, somme de contrôle ${r === "crc" ? "FAUSSE" : "correcte"}`);
          m.classes.forEach((n, k) => e(`  classe ${String(k).padStart(2)} : ${n}`));
        }
        e("OPC-R2 : coupé");
        break;
      }
      case "r": e(h.endommage ? "Radio SX1262 : EN ÉCHEC (code -2)" : "Radio SX1262 : OK (code 0)"); break;
      case "m": {
        const st = this.etatNoeud(id); st.nbReveils++;
        const m = this.mesurer_(h);
        e(this.ligneMesure(m));
        e("Trame (hexadécimal) : " + enHex(encoderTrame(m)));
        break;
      }
      case "h": this.menuDiagnostic(h); break;
    }
    this.notifier();
  }

  /* --------------------------------------------- navigateur, ChirpStack */
  /** Ouvre une adresse depuis un poste (ou le serveur lui-même). */
  ouvrir(depuisId: string, url: string): PageNavigateur {
    const err = (code: string, message: string): PageNavigateur => ({ ok: false, titre: "Ce site est inaccessible", type: "erreur", code, message });
    const m = url.trim().match(/^(?:https?:\/\/)?([^/:]+)(?::(\d+))?(\/[^\s]*)?$/i);
    if (!m) return err("ERR_INVALID_URL", "Adresse invalide.");
    const hote = m[1], port = Number(m[2] || 80), chemin = m[3] || "/";
    const depuis = this.eq(depuisId)!;
    let serveur: Equipement | undefined;
    const local = hote === "localhost" || hote === "127.0.0.1";
    if (local) { if (depuis.type !== "serveur") return err("ERR_CONNECTION_REFUSED", "localhost désigne ce poste lui-même : aucun service CagPoY n'y tourne."); serveur = depuis; }
    else {
      const w = wifi(this.montage, depuis, this.dhcp);
      if (!w.connecte) return err("ERR_INTERNET_DISCONNECTED", `Ce poste n'est pas connecté au Wi-Fi (${w.raison}).`);
      serveur = this.parType("serveur").find(s => wifi(this.montage, s, this.dhcp).ip === hote);
      if (!serveur) return err("ERR_CONNECTION_TIMED_OUT", `Aucun appareil ne répond à l'adresse ${hote}.`);
      if (serveur.id !== depuis.id && !serveur.config.pareFeu[`${port}/tcp`]) return err("ERR_CONNECTION_TIMED_OUT", `Le pare-feu du serveur bloque le port ${port}.`);
    }
    if (this.pile.get(serveur.id) !== "lancee") return err("ERR_CONNECTION_REFUSED", "Aucun service n'écoute sur ce port (la pile n'est pas démarrée).");
    if (port === 8080) return { ok: true, titre: "ChirpStack", type: "chirpstack" };
    if (port === 3000) return { ok: true, titre: "Grafana · CagPoY · mesures et pollen", type: "grafana" };
    if (port === 1880 && chemin.startsWith("/cagpoy")) return { ok: true, titre: "CagPoY : mesures", type: "cagpoy" };
    if (port === 1880 && chemin.startsWith("/export.csv")) return { ok: true, titre: "cagpoy-mesures.csv", type: "csv" };
    if (port === 1880) return { ok: true, titre: "Node-RED", type: "nodered" };
    return err("ERR_CONNECTION_REFUSED", `Aucun service n'écoute sur le port ${port}.`);
  }

  /** Ajoute une commande descendante dans la file d'attente d'un appareil ChirpStack. */
  mettreEnFile(serveurId: string, devEui: string, commande: { commande: string; minutes?: number }) {
    const t = this.trouverAppareil(this.eq(serveurId)!.config.chirpstack, devEui);
    if (t) { (t.ap.file ??= []).push(commande); this.notifier(); }
  }

  /**
   * Comme essais/test_integration.py : publie sur Mosquitto un message au format de ChirpStack,
   * sans passer par la radio. Faux si Mosquitto n'est pas démarré.
   */
  injecterMqtt(serveurId: string, evenement: any): boolean {
    if (this.pile.get(serveurId) !== "lancee") return false;
    this.mqtt.unshift({ t: this.temps, sujet: `application/essai/device/${evenement.deviceInfo.devEui}/event/up`, taille: JSON.stringify(evenement).length });
    this.nodeRed(this.eq(serveurId)!, { payload: evenement });
    this.notifier();
    return true;
  }
  /** Efface de la base tout ce qui concerne un appareil (nettoyage après un test). */
  effacerAppareil(devEui: string) {
    this.base.mesures = this.base.mesures.filter(m => m.dev_eui !== devEui);
    this.base.anomalies = this.base.anomalies.filter(a => a.dev_eui !== devEui);
    this.base.noeuds = this.base.noeuds.filter(n => n.dev_eui !== devEui);
    this.notifier();
  }

  ipDe(eqId: string): EtatWifi { const e = this.eq(eqId); return e ? wifi(this.montage, e, this.dhcp) : { connecte: false }; }
  broches(eqId: string) { const e = this.eq(eqId); return e ? brochesDe(e) : []; }
}

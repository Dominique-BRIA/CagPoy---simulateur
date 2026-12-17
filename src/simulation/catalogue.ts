// Catalogue des équipements : broches, réglages par défaut, propriétés physiques cachées.
import { configParDefaut } from "../projet/projet";
import type { Broche, Equipement, TypeEquipement } from "./types";

// Broches de la Heltec Wireless Stick Lite V3 sorties sur les connecteurs (simulées).
// Rôles particuliers tirés du fichier de la carte (pins_arduino.h) et de la fiche ESP32-S3.
export const GPIO_HELTEC = [2, 3, 4, 5, 6, 7, 17, 18, 19, 20, 21, 26, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 45, 46, 47, 48];
export const REMARQUES_GPIO: Record<number, string> = {
  1: "mesure de la batterie (interne)", 3: "broche JTAG", 19: "USB D−", 20: "USB D+",
  35: "LED de la carte", 36: "commande Vext de la carte", 37: "activation de la mesure de batterie",
  45: "broche de démarrage (strapping)", 46: "broche de démarrage (strapping)",
};
export const GPIO_RESERVES_CARTE = [35, 36, 37];
export const GPIO_RADIO = [8, 9, 10, 11, 12, 13, 14];
/** Entrées analogiques utilisables avec la radio (ADC1 de l'ESP32-S3). */
export const ADC1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export interface DefinitionType {
  nom: string; court: string; categorie: string; description: string;
  broches: () => Broche[];
  config: () => Record<string, any>;
  cache: () => Record<string, any>;
}

const hex = (n: number) => Array.from({ length: n }, () => "0123456789ABCDEF"[Math.floor(Math.random() * 16)]).join("");
const mac = () => Array.from({ length: 6 }, () => hex(2)).join(":");
export const aleatoireHex = hex;

const simple = (ids: string[], alim = "VCC"): Broche[] =>
  ids.map(id => ({ id, role: id === "GND" ? "gnd" : id === alim ? "alim_in" : "signal" }));

export const TYPES: Record<TypeEquipement, DefinitionType> = {
  heltec: {
    nom: "Heltec Wireless Stick Lite V3", court: "Heltec V3", categorie: "Nœud capteur",
    description: "Microcontrôleur ESP32-S3 et radio LoRa SX1262 (868 MHz) : le cerveau du nœud.",
    broches: () => [
      { id: "3V3", role: "alim3v3" }, { id: "5V", role: "alim5v" }, { id: "GND", role: "gnd" },
      { id: "BAT+", role: "bat_in" }, { id: "BAT-", role: "gnd" }, { id: "ANT", role: "rf" }, { id: "USB", role: "usb" },
      ...GPIO_HELTEC.map(n => ({ id: "GPIO" + n, role: "gpio" as const, numero: n })),
    ],
    // source = config.h en cours d'édition ; flash = programme réellement téléversé.
    config: () => ({ source: configParDefaut(), flash: null }),
    cache: () => ({ facteurPont: 4.9, ctrlActif: "HIGH", revision: "V3.1" }),
  },
  opc: {
    nom: "Alphasense OPC-R2", court: "OPC-R2", categorie: "Capteurs",
    description: "Compteur optique de particules : 16 classes de taille, bus SPI, alimentation 5 V (4,7 à 5,3 V).",
    broches: () => simple(["VCC", "GND", "SCK", "SDO", "SDI", "SS"]), config: () => ({}), cache: () => ({}),
  },
  bme: {
    nom: "BME280 (module I2C)", court: "BME280", categorie: "Capteurs",
    description: "Température, humidité, pression. Module alimenté en 3,3 V (3,6 V au plus).",
    broches: () => simple(["VCC", "GND", "SDA", "SCL"]), config: () => ({}),
    cache: () => ({ biaisT: Math.round((Math.random() - 0.5) * 80) / 100, adresse: Math.random() < 0.5 ? "0x76" : "0x77" }),
  },
  anemo: {
    nom: "Anémomètre à godets", court: "Anémomètre", categorie: "Capteurs",
    description: "Contact sec : une impulsion par tour. Fiche : 1 impulsion par seconde = 2,4 km/h.",
    broches: () => [{ id: "FIL1", role: "signal" }, { id: "FIL2", role: "signal" }],
    config: () => ({}), cache: () => ({ msParHz: 0.667 }),
  },
  pluie: {
    nom: "Capteur de pluie capacitif", court: "Pluie", categorie: "Capteurs",
    description: "Sortie analogique : la tension baisse quand il est mouillé.",
    broches: () => simple(["VCC", "GND", "AOUT"]), config: () => ({}),
    cache: () => ({ brutSec: 2900 + Math.round(Math.random() * 150), brutMouille: 1100 + Math.round(Math.random() * 150) }),
  },
  batterie: {
    nom: "Batterie Li-ion 1S 10 000 mAh", court: "Batterie", categorie: "Alimentation",
    description: "3,0 à 4,2 V. La polarité du connecteur vendu avec n'est pas garantie : à vérifier au multimètre.",
    broches: () => [{ id: "+", role: "puissance" }, { id: "-", role: "puissance" }],
    config: () => ({ connecteurRetourne: false }),
    cache: () => ({ polarite: Math.random() < 0.5 ? "inversée" : "normale", charge: 0.85, capacite: 10000 }),
  },
  mt3608: {
    nom: "Module élévateur MT3608", court: "MT3608", categorie: "Alimentation",
    description: "Élève la tension de la batterie. La sortie se règle avec la vis du potentiomètre.",
    broches: () => ["IN+", "IN-", "OUT+", "OUT-"].map(id => ({ id, role: "puissance" as const })),
    config: () => ({ potentiometre: 38.46 }),  // % de course ; 38,46 % donne 12 V, réglage d'usine
    cache: () => ({}),
  },
  inter: {
    nom: "Interrupteur 5 V (IRLML6402 + NPN)", court: "Interrupteur 5 V", categorie: "Alimentation",
    description: "Coupe le 5 V de l'OPC entre deux mesures. CMD à l'état haut = OPC alimenté.",
    broches: () => [{ id: "IN", role: "puissance" }, { id: "OUT", role: "puissance" }, { id: "CMD", role: "signal" }, { id: "GND", role: "gnd" }],
    config: () => ({ resistanceGrille: true }), cache: () => ({}),
  },
  antenne: {
    nom: "Antenne", court: "Antenne", categorie: "Radio",
    description: "À visser avant toute mise sous tension : une radio qui émet sans antenne peut se détruire.",
    broches: () => [{ id: "RF", role: "rf" }],
    config: () => ({ frequence: "868 MHz" }), cache: () => ({}),
  },
  passerelle: {
    nom: "Passerelle LoRaWAN Strataggem", court: "Passerelle", categorie: "Réseau",
    description: "Écoute la radio LoRa et relaie les trames au serveur par le Wi-Fi.",
    broches: () => [{ id: "ANT", role: "rf" }],
    config: () => ({ alimentee: false, ssid: "", motDePasse: "", frequence: "EU868", protocole: "Semtech UDP",
                     serveur: "", portMontant: 1700, portDescendant: 1700 }),
    cache: () => ({ eui: hex(16), mac: mac() }),
  },
  routeur: {
    nom: "Point d'accès Wi-Fi du laboratoire", court: "Wi-Fi labo", categorie: "Réseau",
    description: "Réseau local 192.168.1.0/24, sans Internet. Distribue les adresses (DHCP).",
    broches: () => [],
    config: () => ({ ssid: "LABO-IOT", motDePasse: "cagpoy2027", reservations: [] as { mac: string; ip: string }[] }),
    cache: () => ({}),
  },
  serveur: {
    nom: "Ordinateur serveur", court: "Serveur", categorie: "Réseau",
    description: "PC du laboratoire : ChirpStack, Mosquitto, Node-RED, PostgreSQL et Grafana.",
    broches: () => [],
    config: () => ({
      virtualisation: false, docker: false, python: false, node: false, projetCopie: false,
      ssid: "", motDePasse: "", ipMode: "DHCP", ipFixe: "192.168.1.10",
      pareFeu: { "1700/udp": false, "3001/tcp": false, "3000/tcp": false, "1880/tcp": false, "8080/tcp": false },
      chirpstack: { motDePasseChange: false, secretChange: false, passerelles: [], profils: [], applications: [] },
      mosquittoAnonyme: true,
    }),
    cache: () => ({ mac: mac() }),
  },
  pcprog: {
    nom: "Poste de programmation", court: "Poste Arduino", categorie: "Outils",
    description: "Ordinateur avec l'outil Arduino, relié au nœud par USB pour téléverser le programme.",
    broches: () => [{ id: "USB", role: "usb" }],
    config: () => ({ ide: false, paquetHeltec: "", radiolib: "", bme: false, pilote: false, carte: "" }),
    cache: () => ({}),
  },
  poste: {
    nom: "Ordinateur d'un utilisateur", court: "Utilisateur", categorie: "Outils",
    description: "Consulte les pages du serveur dans un navigateur, par le Wi-Fi.",
    broches: () => [],
    config: () => ({ ssid: "", motDePasse: "", url: "http://192.168.1.10:1880/cagpoy" }),
    cache: () => ({ mac: mac() }),
  },
};

export const PALETTE: TypeEquipement[] = ["heltec", "opc", "bme", "anemo", "pluie", "batterie", "mt3608", "inter",
  "antenne", "passerelle", "routeur", "serveur", "pcprog", "poste"];

let compteur = 0;
export function creerEquipement(type: TypeEquipement, x: number, y: number, nom?: string): Equipement {
  const t = TYPES[type];
  compteur++;
  return { id: `${type}-${Date.now().toString(36)}-${compteur}`, type, nom: nom || t.court, x, y,
           config: t.config(), cache: t.cache(), endommage: null };
}

export const brochesDe = (eq: Equipement) => TYPES[eq.type].broches();

/** Tension de sortie du MT3608 selon la course du potentiomètre (2 à 28 V). */
export const tensionMt3608 = (pct: number) => Math.round((2 + pct * 0.26) * 100) / 100;

export const OPTIONS = {
  cartes: [
    ["Heltec-esp32:esp32:heltec_wireless_stick_lite_V3", "Heltec Wireless Stick Lite(V3)"],
    ["Heltec-esp32:esp32:heltec_wifi_lora_32_V3", "Heltec WiFi LoRa 32(V3)"],
    ["Heltec-esp32:esp32:heltec_wifi_lora_32_V2", "Heltec WiFi LoRa 32(V2)"],
    ["esp32:esp32:esp32", "ESP32 Dev Module"],
  ] as [string, string][],
  radiolib: ["", "7.8.1", "8.0.0"],
  regions: ["EU868", "US915", "AS923", "IN865"],
  mac: ["LoRaWAN 1.0.2", "LoRaWAN 1.0.3", "LoRaWAN 1.0.4", "LoRaWAN 1.1.0"],
  rp: ["RP002-1.0.3", "RP002-1.0.2", "A", "B"],
  frequencesPasserelle: ["EU868", "US915", "AS923"],
  protocoles: ["Semtech UDP", "Basic Station"],
  frequencesAntenne: ["868 MHz", "433 MHz", "915 MHz"],
};

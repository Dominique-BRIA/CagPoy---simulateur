// Assistant : diagnostic déterministe de la chaîne, puis base de connaissances.
// Le verdict vient toujours du moteur ; l'assistant en ligne ne fait que l'expliquer.
import type { Simulateur } from "./moteur";
import { verifier, type Resultat } from "./regles";

export interface Maillon { nom: string; etat: "ok" | "echec" | "inconnu"; detail: string; eq?: string; onglet?: string }

/** Suit la chaîne du nœud jusqu'à la base, dans l'ordre, et s'arrête au premier maillon cassé. */
const ESSAI = "essai-integration";

export function chaine(s: Simulateur): Maillon[] {
  const h = s.montage.equipements.find(e => e.type === "heltec");
  const srv = s.montage.equipements.find(e => e.type === "serveur");
  const M: Maillon[] = [];
  if (!h) return [{ nom: "Nœud", etat: "echec", detail: "Aucune carte Heltec dans le montage." }];
  const j = s.journal;
  const dernier = (f: (e: typeof j[number]) => boolean) => [...j].reverse().find(f);
  M.push({ nom: "Programme téléversé", etat: h.config.flash ? "ok" : "echec", eq: h.id, onglet: "programme",
    detail: h.config.flash ? "La carte a un programme." : "Relier la carte au poste de programmation (USB) et téléverser." });
  M.push({ nom: "Carte alimentée", etat: s.elec.heltecAlimentee(h.id) ? "ok" : "echec", eq: h.id, onglet: "cablage",
    detail: h.endommage ? `Carte détruite : ${h.endommage}` : s.elec.heltecAlimentee(h.id) ? "Sous tension." : "Brancher la batterie sur BAT+ / BAT− (ou l'USB)." });
  const radio = dernier(e => e.protocole === "LoRa" && e.de === h.nom);
  M.push({ nom: "La passerelle entend le nœud", etat: !radio ? "inconnu" : radio.statut === "ok" ? "ok" : "echec", eq: h.id, onglet: "cablage",
    detail: !radio ? "Aucune émission pour l'instant : laisser tourner la simulation." : radio.statut === "ok" ? `${radio.resume}.` : `Perdue : ${radio.raison}.` });
  const udp = dernier(e => e.protocole === "UDP" || e.protocole === "WebSocket");
  const gw = s.montage.equipements.find(e => e.type === "passerelle");
  M.push({ nom: "La passerelle joint le serveur", etat: !udp ? "inconnu" : udp.statut === "ok" ? "ok" : "echec", eq: gw?.id, onglet: "config",
    detail: !udp ? "Pas encore de relais." : udp.statut === "ok" ? "Relais reçu par le serveur." : `Bloqué : ${udp.raison}.` });
  const cs = dernier(e => e.protocole === "ChirpStack");
  M.push({ nom: "ChirpStack accepte et décode", etat: !cs ? "inconnu" : cs.statut === "ok" ? "ok" : "echec", eq: srv?.id, onglet: "chirpstack",
    detail: !cs ? "Rien reçu par ChirpStack." : cs.statut === "ok" ? cs.resume + "." : `Refus : ${cs.raison}.` });
  const sql = dernier(e => e.protocole === "SQL" && e.appareil !== ESSAI);   // la trame d'essai des tests n'est pas le nœud
  M.push({ nom: "Node-RED enregistre la mesure", etat: !sql ? "inconnu" : sql.statut === "ok" ? "ok" : "echec", eq: srv?.id, onglet: "base",
    detail: !sql ? "Aucune trame n'a atteint Node-RED." : sql.statut === "ok" ? "Mesure enregistrée dans la base." : `Rejetée : ${sql.raison}.` });
  // On s'arrête au premier maillon cassé : la suite ne peut pas être jugée.
  const i = M.findIndex(x => x.etat === "echec");
  if (i >= 0) for (let k = i + 1; k < M.length; k++) if (M[k].etat !== "ok") M[k] = { ...M[k], etat: "inconnu", detail: "Dépend du maillon précédent." };
  return M;
}

export interface Conseil { titre: string; texte: string; eq?: string; onglet?: string; guide?: string }

/** Le prochain pas : le premier maillon cassé, sinon la première règle en erreur, dans l'ordre du guide. */
export function prochainPas(s: Simulateur): Conseil {
  const c = chaine(s).find(m => m.etat === "echec");
  const regles = verifier(s);
  const erreur = regles.find(r => r.statut === "erreur");
  if (c) {
    const r = regles.find(x => x.statut === "erreur" && x.eq === c.eq) ?? erreur;
    return { titre: c.nom + " : à corriger", texte: c.detail + (r ? ` Règle concernée : ${r.titre} — ${r.message}` : ""), eq: r?.eq ?? c.eq, onglet: r?.onglet ?? c.onglet, guide: r?.guide };
  }
  if (erreur) return { titre: erreur.titre, texte: erreur.message, eq: erreur.eq, onglet: erreur.onglet, guide: erreur.guide };
  const att = regles.find(r => r.statut === "attention");
  if (att) return { titre: "Tout fonctionne. Une amélioration :", texte: `${att.titre} — ${att.message}`, eq: att.eq, onglet: att.onglet, guide: att.guide };
  return { titre: "Tout fonctionne", texte: "Le montage respecte toutes les règles du guide. Lancer les tests d'intégration pour le prouver." };
}

/* ---------------------------------------------------- base de connaissances */
export interface Fiche { titre: string; mots: string[]; texte: string; guide?: string }

export const FICHES: Fiche[] = [
  { titre: "Le nœud affiche « Adhésion refusée (-1116) »", mots: ["adhesion", "1116", "join", "rejoindre", "refusee"], guide: "8",
    texte: "Le nœud n'a reçu aucune réponse. Dans l'ordre : la passerelle entend-elle le nœud (antenne, distance) ? joint-elle le serveur (adresse, port 1700, pare-feu) ? est-elle déclarée dans ChirpStack ? le DevEUI et l'AppKey de config.h sont-ils ceux de ChirpStack ? le profil est-il en LoRaWAN 1.0.4 ?" },
  { titre: "MIC invalide dans ChirpStack", mots: ["mic", "invalide", "cle", "appkey"], guide: "5.3",
    texte: "Le message n'a pas été signé avec la clé attendue : l'AppKey de config.h diffère de celle de ChirpStack, ou le profil est en LoRaWAN 1.1 alors que le programme est en 1.0.4." },
  { titre: "La passerelle n'est pas « en ligne »", mots: ["passerelle", "gateway", "ligne", "last seen", "vue"], guide: "3",
    texte: "Vérifier : alimentation, Wi-Fi (SSID et mot de passe), adresse du serveur, ports 1700/1700, pare-feu du serveur (1700/udp), pile démarrée, passerelle déclarée avec son identifiant exact." },
  { titre: "Les trames arrivent mais la base reste vide", mots: ["base", "vide", "decode", "object", "codec", "invalide"], guide: "5.1",
    texte: "Si ChirpStack montre des trames sans champ « object », le codec manque dans le profil d'appareil : coller le fichier codec-cagpoy.js. Node-RED rejette alors la trame comme « trame invalide »." },
  { titre: "Drapeau 0x04 : le BME280 est muet", mots: ["bme", "0x04", "temperature", "muet", "i2c"], guide: "6.1",
    texte: "Faire le test « i » du mode diagnostic. Si aucun appareil n'est trouvé : SDA sur GPIO 41, SCL sur GPIO 42 (non inversés), VCC sur 3V3, GND sur la masse." },
  { titre: "Drapeau 0x01 : l'OPC-R2 est muet", mots: ["opc", "0x01", "muet", "spi", "particules"], guide: "7.2",
    texte: "Test « 5 » : l'OPC doit recevoir 5,0 V pendant la commande. Test « o » : il doit répondre. Vérifier le bus SPI (SCK 4, SDO→5, SDI→6, SS 7) et la masse commune." },
  { titre: "Régler le MT3608", mots: ["mt3608", "potentiometre", "5v", "tension", "elevateur", "12"], guide: "6.3",
    texte: "Ces modules sortent souvent d'usine bien au-dessus de 5 V. Alimenter l'entrée, mesurer OUT+ au multimètre, tourner le potentiomètre jusqu'à 5,0 V, et seulement ensuite brancher l'OPC." },
  { titre: "Polarité de la batterie", mots: ["batterie", "polarite", "inverse", "connecteur", "jst"], guide: "6.3",
    texte: "Mesurer au multimètre : si la tension est négative entre « + » et « − », le connecteur est inversé. Le retourner avant de le brancher, sinon la carte est détruite." },
  { titre: "Mon adresse IP change", mots: ["ip", "dhcp", "adresse", "fixe", "reservation", "redemarre"], guide: "1.4",
    texte: "En DHCP, le serveur peut recevoir une autre adresse à chaque redémarrage ; la passerelle envoie alors dans le vide. Donner au serveur une adresse fixe, ou une réservation dans le point d'accès." },
  { titre: "Ouvrir le pare-feu", mots: ["pare-feu", "parefeu", "port", "1700", "3000", "1880", "bloque"], guide: "1.5",
    texte: "1700/udp pour la passerelle (3001/tcp en Basic Station), 3000/tcp pour Grafana, 1880/tcp pour Node-RED et la page CagPoY, 8080/tcp pour l'interface de ChirpStack." },
  { titre: "La compilation échoue", mots: ["compilation", "televerser", "arduino", "radiolib", "erreur", "build"], guide: "4.1",
    texte: "Installer le paquet de cartes Heltec, RadioLib en version 7.x (pas la 8), Adafruit BME280, donner l'accès au port série (sudo usermod -aG dialout $USER), et choisir la carte « Heltec Wireless Stick Lite(V3) »." },
  { titre: "Faire les tests unitaires du matériel", mots: ["test", "unitaire", "diagnostic", "materiel", "menu"], guide: "11.2",
    texte: "Dans config.h, MODE_DIAGNOSTIC = 1, téléverser, puis taper une lettre dans le moniteur série : l, i, b, v, p, a, 5, o, r, m. Remettre 0 avant l'installation." },
  { titre: "Faire les tests d'intégration", mots: ["integration", "test", "chaine", "bout"], guide: "11.4",
    texte: "Une fois la pile démarrée, l'onglet Tests publie une trame d'essai sur Mosquitto, vérifie qu'elle arrive dans la base, que 85 °C est rejeté, que Grafana et la page répondent, puis efface la trame." },
  { titre: "Le nœud ne capte rien de loin", mots: ["portee", "distance", "rssi", "sf", "loin", "signal"], guide: "10.2",
    texte: "Plus le nœud est loin, plus il faut un facteur d'étalement lent (SF12), qui consomme davantage. Visser les antennes, les placer en hauteur, rapprocher le nœud de la passerelle." },
];

const normaliser = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function chercher(question: string): Fiche[] {
  const q = normaliser(question);
  return FICHES.map(f => ({ f, score: f.mots.filter(m => q.includes(normaliser(m))).length + (q.includes(normaliser(f.titre).slice(0, 12)) ? 2 : 0) }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map(x => x.f);
}

/** Contexte envoyé à l'assistant en ligne : l'état exact, pour qu'il n'invente rien. */
export function contexte(s: Simulateur): string {
  const ch = chaine(s).map(m => `- ${m.nom} : ${m.etat} (${m.detail})`).join("\n");
  const regles = verifier(s).filter(r => r.statut !== "ok").map((r: Resultat) => `- [${r.statut}] ${r.titre} : ${r.message} (guide ${r.guide ?? "-"})`).join("\n");
  const serie = [...s.serie.values()].flat().slice(-12).join("\n");
  return `CHAÎNE DU NŒUD\n${ch}\n\nRÈGLES NON RESPECTÉES\n${regles || "(aucune)"}\n\nDERNIÈRES LIGNES DU MONITEUR SÉRIE\n${serie || "(vide)"}`;
}

/** Interroge l'assistant en ligne (fonction /api/aide) : la réponse, ou la raison de l'échec. */
export async function demanderEnLigne(question: string, ctx: string): Promise<{ reponse?: string; erreur?: string }> {
  try {
    const ctrl = new AbortController();
    const minuterie = setTimeout(() => ctrl.abort(), 50000);
    const r = await fetch("/api/aide", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, contexte: ctx }), signal: ctrl.signal });
    clearTimeout(minuterie);
    const d = await r.json().catch(() => ({}));
    if (r.ok && typeof d.reponse === "string") return { reponse: d.reponse };
    return { erreur: typeof d.erreur === "string" ? d.erreur : r.status === 404 ? "pas de service en ligne sur cette copie" : undefined };
  } catch { return { erreur: "Pas de réponse du serveur." }; }
}

// Tests du guide de montage (chapitre 11), exécutables dans le simulateur.
import { PROJET } from "../projet/projet";
import { tensionMt3608 } from "./catalogue";
import type { Simulateur } from "./moteur";
import { encoderTrame, type Mesure } from "./trame";

export interface ResultatTest { id: string; titre: string; ok: boolean; detail: string; aFaire?: string }

/* ----------------------------------------------------------- matériel */
/**
 * Tests unitaires du matériel (M1 à M13). Comme en vrai, ils passent par le
 * mode diagnostic du programme : sans lui, on indique comment l'activer.
 */
export function testsMateriel(s: Simulateur, heltecId: string): ResultatTest[] {
  const h = s.eq(heltecId)!;
  const R: ResultatTest[] = [];
  const bat = s.montage.equipements.find(e => e.type === "batterie");
  const mt = s.montage.equipements.find(e => e.type === "mt3608");
  if (bat) {
    const t = s.mesurer(bat.id, "+");
    R.push({ id: "M1", titre: "Batterie (multimètre)", ok: !/INVERSÉ/.test(t), detail: t });
  }
  if (mt) {
    const v = tensionMt3608(mt.config.potentiometre);
    const alimente = (s.elec.tension(mt.id, "IN+") ?? 0) > 2;
    R.push({ id: "M2", titre: "MT3608 (multimètre, sans charge)", ok: alimente && v >= 4.9 && v <= 5.1,
      detail: alimente ? `${v.toFixed(2).replace(".", ",")} V` : "Entrée non alimentée : brancher la batterie sur IN+ / IN− pour mesurer." });
  }
  const fl = h.config.flash;
  if (!s.elec.heltecAlimentee(heltecId) || h.endommage) {
    R.push({ id: "M3", titre: "Carte Heltec", ok: false, detail: h.endommage ? `Carte détruite : ${h.endommage}` : "Carte non alimentée (batterie ou USB)." });
    return R;
  }
  if (!fl?.config.MODE_DIAGNOSTIC) {
    R.push({ id: "M3", titre: "Mode diagnostic", ok: false, detail: "Les tests M3 à M13 passent par le mode diagnostic.",
      aFaire: "Dans l'onglet Programme : MODE_DIAGNOSTIC = 1, puis Téléverser." });
    return R;
  }
  const lire = (touche: string) => {
    const avant = (s.serie.get(heltecId) ?? []).length;
    s.toucheDiagnostic(heltecId, touche);
    return (s.serie.get(heltecId) ?? []).slice(avant).join("\n");
  };
  R.push({ id: "M3", titre: "Carte et LED (touche l)", ok: /LED : 5 éclats/.test(lire("l")), detail: "La LED clignote 5 fois." });
  const r = lire("r");
  R.push({ id: "M4", titre: "Radio SX1262 (touche r)", ok: /OK/.test(r), detail: r.split("\n").pop()! });
  const i = lire("i");
  R.push({ id: "M5", titre: "Bus I2C (touche i)", ok: /0x7[67]/.test(i), detail: i.split("\n").pop()! });
  const b = lire("b");
  const t = Number((b.match(/BME280 : ([\d.-]+) °C/) || [])[1]);
  R.push({ id: "M6", titre: "BME280 (touche b)", ok: !isNaN(t) && t > 10 && t < 45, detail: b.split("\n").pop()! });
  const v = lire("v");
  const mv = Number((v.match(/(\d+) mV/) || [])[1]);
  const reel = bat ? (3.0 + 1.2 * bat.cache.charge) * 1000 : 0;
  R.push({ id: "M7", titre: "Mesure de batterie (touche v + multimètre)", ok: reel > 0 && Math.abs(mv - reel) / reel < 0.02,
    detail: `Carte : ${mv} mV ; multimètre : ${Math.round(reel)} mV`, aFaire: reel > 0 && Math.abs(mv - reel) / reel >= 0.02 ? "Corriger VBAT_FACTEUR ou VBAT_CTRL_ACTIF (guide 7.3)." : undefined });
  const p = lire("p").split("\n").map(l => Number((l.match(/brute : (\d+)/) || [])[1])).filter(x => !isNaN(x));
  const ecart = p.length ? Math.max(...p) - Math.min(...p) : 9999;
  R.push({ id: "M8", titre: "Capteur de pluie (touche p)", ok: p.length > 0 && ecart < 200 && Math.max(...p) > 0,
    detail: p.length ? `Valeurs brutes de ${Math.min(...p)} à ${Math.max(...p)}` : "Aucune lecture", aFaire: ecart >= 200 ? "Valeurs instables : entrée en l'air (câblage AOUT, VCC, GND)." : undefined });
  const a = lire("a");
  R.push({ id: "M9", titre: "Anémomètre (touche a)", ok: /: [1-9]\d* impulsions/.test(a), detail: a.split("\n").pop()! });
  const cinq = lire("5");
  const vo = Number(((cinq.match(/: ([\d,]+) V\)/) || [])[1] || "0").replace(",", "."));
  R.push({ id: "M10", titre: "Interrupteur 5 V (touche 5 + multimètre)", ok: vo >= 4.9 && vo <= 5.1, detail: `${vo.toFixed(2).replace(".", ",")} V pendant la commande` });
  const o = lire("o");
  R.push({ id: "M11", titre: "OPC-R2 (touche o)", ok: /OUI/.test(o) && /correcte/.test(o), detail: (o.match(/réponse[^\n]*/) || ["OPC-R2 : pas de réponse"])[0] });
  const m = lire("m");
  R.push({ id: "M13", titre: "Nœud complet (touche m)", ok: /Trame \(hexadécimal\) : [0-9A-F]{98}$/m.test(m), detail: (m.match(/Mesure : [^\n]*/) || [""])[0] });
  return R;
}

/* ----------------------------------------------------------- logiciel */
/** Les 14 tests unitaires du logiciel (essais/tests-unitaires.test.js), sur le code du projet. */
export function testsLogiciels(): ResultatTest[] {
  const codec = new Function(PROJET.codecSource + "\n;return { decodeUplink, encodeDownlink };")();
  const M: Mesure = { classes: [5000, 3000, 900, 400, 200, 120, 80, 50, 30, 20, 15, 10, 8, 6, 4, 22], duree_s: 20, debit_ml_s: 5.5,
    temperature: 24.37, humidite: 78.5, pression: 935.2, vent_ms: 1.25, pluie: 0, batterie_mv: 3987, drapeaux: 0x10 };
  const bloc = (id: string) => {
    const mem: Record<string, unknown> = {};
    const f = new Function("msg", "node", "flow", PROJET.fonctionsNodeRed[id]);
    return (msg: any) => f(msg, { warn() {} }, { get: (k: string) => mem[k], set: (k: string, v: unknown) => { mem[k] = v; } });
  };
  const message = (m = M, extra: any = {}) => ({ payload: { time: "2026-12-17T08:00:00Z", fCnt: 12, fPort: 1,
    deviceInfo: { devEui: "70b3d57ed0000001", deviceName: "cagpoy-ensp" }, rxInfo: [{ rssi: -98, snr: 4.5 }, { rssi: -71, snr: 9.2 }],
    object: codec.decodeUplink({ bytes: encoderTrame(m), fPort: 1 }).data, ...extra } });
  const cas: [string, () => boolean][] = [
    ["Décodeur : une trame de 49 octets redonne les valeurs", () => { const d = codec.decodeUplink({ bytes: encoderTrame(M), fPort: 1 }).data; return JSON.stringify(d.classes) === JSON.stringify(M.classes) && Math.abs(d.temperature - 24.37) < 0.01 && d.pression === 935.2; }],
    ["Décodeur : températures négatives", () => codec.decodeUplink({ bytes: encoderTrame({ ...M, temperature: -5.5 }), fPort: 1 }).data.temperature === -5.5],
    ["Décodeur : drapeaux d'état", () => { const d = codec.decodeUplink({ bytes: encoderTrame({ ...M, drapeaux: 0x23 }), fPort: 1 }).data; return d.opc_muet && d.batterie_faible && d.opc_crc_faux && !d.bme_muet; }],
    ["Décodeur : trame courte, version, port", () => !!codec.decodeUplink({ bytes: encoderTrame(M).slice(0, 30), fPort: 1 }).errors && !!codec.decodeUplink({ bytes: encoderTrame(M), fPort: 7 }).warnings],
    ["Décodeur : commandes descendantes", () => JSON.stringify(codec.encodeDownlink({ data: { commande: "periode", minutes: 30 } })) === JSON.stringify({ bytes: [1, 30], fPort: 10 }) && !!codec.encodeDownlink({ data: { commande: "periode", minutes: 2 } }).errors],
    ["Node-RED « contrôler » : trame correcte acceptée", () => { const r = bloc("controler")(message()); return !!r[0] && r[1] === null; }],
    ["Node-RED « contrôler » : 85 °C rejeté", () => bloc("controler")(message({ ...M, temperature: 85 }))[1]?.params[1] === "hors plage"],
    ["Node-RED « contrôler » : doublon repéré", () => { const c = bloc("controler"); c(message()); return c(message())[1]?.params[1] === "doublon"; }],
    ["Node-RED « contrôler » : trame non décodée signalée", () => { const x = message(); delete (x.payload as any).object; return bloc("controler")(x)[1]?.params[1] === "trame invalide"; }],
    ["Node-RED « mettre en forme » : concentration = comptes / volume", () => bloc("mettre-en-forme")(message()).params[4][15] === 200000],
    ["Node-RED « mettre en forme » : meilleure réception radio", () => bloc("mettre-en-forme")(message()).params[14] === -71],
    ["Node-RED « mettre en forme » : OPC muet sans concentration", () => bloc("mettre-en-forme")(message({ ...M, drapeaux: 1 })).params[4] === null],
    ["Node-RED « défauts signalés » : un drapeau = une anomalie", () => bloc("etat-capteurs")(bloc("mettre-en-forme")(message({ ...M, drapeaux: 0x06 })))[0].length === 2],
    ["Node-RED « en CSV » : 27 colonnes, virgule décimale", () => { const r = bloc("export-csv")({ payload: [{ horodatage: new Date(), nom: "x", temperature: 24.5, concentrations: Array(16).fill(1.5) }] }); const [t, l] = r.payload.replace("\ufeff", "").split("\r\n"); return t.split(";").length === 27 && l.includes("24,5"); }],
  ];
  return cas.map(([titre, f], i) => { let ok = false, detail = ""; try { ok = f(); } catch (e: any) { detail = e.message; } return { id: "L" + (i + 1), titre, ok, detail: detail || (ok ? "réussi" : "échoué") }; });
}

/* ---------------------------------------------------------- intégration */
/** Comme essais/test_integration.py : une trame d'essai suit le chemin MQTT → Node-RED → base → pages. */
export function testsIntegration(s: Simulateur): { lignes: string[]; resultats: ResultatTest[] } {
  const srv = s.montage.equipements.find(e => e.type === "serveur");
  const lignes: string[] = [];
  const R: ResultatTest[] = [];
  const v = (id: string, ok: boolean, texte: string) => { R.push({ id, titre: texte, ok, detail: ok ? "OK" : "ÉCHEC" }); lignes.push(`  ${ok ? "OK    " : "ÉCHEC "} ${texte}`); };
  if (!srv) { lignes.push("Aucun serveur dans le montage."); return { lignes, resultats: R }; }
  const EUI = "70b3d57ed00000ff";
  const ip = s.ipDe(srv.id).ip ?? "localhost";
  lignes.push("1. ChirpStack");
  v("I1", s.ouvrir(srv.id, `http://localhost:8080`).ok, "interface web de ChirpStack (port 8080)");
  lignes.push("2. Mosquitto -> Node-RED -> PostgreSQL");
  const objet = new Function(PROJET.codecSource + "\n;return decodeUplink;")()({ bytes: encoderTrame({ classes: Array(16).fill(22), duree_s: 20, debit_ml_s: 5.5,
    temperature: 25, humidite: 70, pression: 935, vent_ms: 1, pluie: 0, batterie_mv: 3900, drapeaux: 0x10 }), fPort: 1 }).data;
  const ev = (fCnt: number, temp: number) => ({ time: s.heure(s.temps + fCnt * 60e3), fCnt, fPort: 1, object: { ...objet, temperature: temp },
    deviceInfo: { applicationId: "essai", deviceName: "essai-integration", devEui: EUI }, rxInfo: [{ gatewayId: "essai", rssi: -80, snr: 7.5 }] });
  const publie = s.injecterMqtt(srv.id, ev(1, 25));
  const ligne = s.base.mesures.find(m => m.dev_eui === EUI);
  v("I2", publie && !!ligne, "trame publiée sur MQTT retrouvée dans la table mesures");
  v("I3", !!ligne && ligne.concentrations?.length === 16 && ligne.rssi === -80, "16 concentrations calculées, qualité radio enregistrée");
  lignes.push("3. Contrôle des valeurs par Node-RED");
  s.injecterMqtt(srv.id, ev(2, 85));
  v("I4", s.base.anomalies.some(a => a.dev_eui === EUI && a.type === "hors plage"), "85 °C rejeté et noté dans la table anomalies");
  lignes.push("4. PostgreSQL -> Grafana");
  v("I5", s.ouvrir(srv.id, "http://localhost:3000").ok, "Grafana répond et lit la base");
  lignes.push("5. Node-RED -> navigateur");
  const poste = s.montage.equipements.find(e => e.type === "poste");
  v("I6", s.ouvrir(poste?.id ?? srv.id, `http://${ip}:1880/cagpoy`).ok, `page /cagpoy servie${poste ? " (depuis le poste utilisateur, par le Wi-Fi)" : ""}`);
  v("I7", s.ouvrir(poste?.id ?? srv.id, `http://${ip}:3000`).ok, `Grafana accessible${poste ? " depuis le poste utilisateur" : ""}`);
  s.effacerAppareil(EUI);
  lignes.push("", `Bilan : ${R.filter(r => r.ok).length} tests réussis sur ${R.length} (trame d'essai effacée)`);
  return { lignes, resultats: R };
}

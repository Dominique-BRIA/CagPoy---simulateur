// Importe le VRAI code du projet CagPoY dans le simulateur : src/projet/genere.json.
//
//   node scripts/importer-projet.mjs [chemin du projet iot-cagpoy]   (défaut : ../iot-cagpoy)
//
// Le simulateur ne réinvente rien : il exécute
//   - le décodeur ChirpStack        (code/codec-cagpoy.js)
//   - les blocs Node-RED déployés   (nodered/flows.json)
//   - les réglages du nœud          (code/cagpoy-noeud/config.h)
//   - les classes de taille         (chirpstack/cagpoy/initdb/01-schema.sql)
//   - le tableau de bord Grafana     (chirpstack/cagpoy/grafana/provisioning/dashboards)
// Ce qui marche (ou casse) dans le simulateur marche (ou casse) en vrai.
// Le fichier produit est versionné : le déploiement n'a pas besoin du projet.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ici = dirname(fileURLToPath(import.meta.url));
const projet = resolve(process.argv[2] || join(ici, "..", "..", "iot-cagpoy"));
const lire = chemin => readFileSync(join(projet, chemin), "utf8");

// config.h : chaque #define devient une valeur par défaut du nœud simulé.
const config = {};
const texte = lire("code/cagpoy-noeud/config.h").replace(/\\\r?\n/g, " ");
for (const [, nom, brut] of texte.matchAll(/^\s*#define\s+(\w+)\s+(.+?)\s*(?:\/\/.*)?$/gm)) {
  const v = brut.trim();
  if (v.startsWith("{")) config[nom] = [...v.matchAll(/0x[0-9A-Fa-f]+/g)].map(m => parseInt(m[0], 16));
  else if (/^0x[0-9A-Fa-f]+ULL$/.test(v)) config[nom] = v.slice(2, -3).toUpperCase().padStart(16, "0");
  else if (v === "HIGH" || v === "LOW") config[nom] = v;
  else if (/^-?\d+$/.test(v)) config[nom] = parseInt(v, 10);
  else if (/^-?\d*\.\d+f?$/.test(v)) config[nom] = parseFloat(v);
}

// flows.json : le code des blocs « function » réellement déployés.
const flux = JSON.parse(lire("nodered/flows.json"));
const fonctionsNodeRed = Object.fromEntries(flux.filter(n => n.type === "function").map(n => [n.id, n.func]));
const sujetMqtt = flux.find(n => n.type === "mqtt in").topic;

// 01-schema.sql : les classes de taille de l'OPC.
const classes = [...lire("chirpstack/cagpoy/initdb/01-schema.sql")
  .matchAll(/\((\d+),\s*([\d.]+),\s*([\d.]+),\s*'([^']+)'\)/g)]
  .map(([, i, a, b, c]) => ({ indice: +i, min: +a, max: +b, categorie: c }));

// Tableau de bord Grafana : titre, type et requête SQL de chaque panneau, tels que déployés.
const tableau = JSON.parse(lire("chirpstack/cagpoy/grafana/provisioning/dashboards/cagpoy-mesures.json"));
const grafana = {
  titre: tableau.title, rafraichissement: tableau.refresh, periode: tableau.time,
  variables: tableau.templating.list.map(v => ({ nom: v.name, requete: v.query })),
  panneaux: tableau.panels.map(p => ({ titre: p.title, type: p.type, format: p.targets[0].format, sql: p.targets[0].rawSql })),
};

const sortie = join(ici, "..", "src", "projet", "genere.json");
mkdirSync(dirname(sortie), { recursive: true });
writeFileSync(sortie, JSON.stringify({
  _avertissement: "Fichier généré par scripts/importer-projet.mjs à partir du projet CagPoY : ne pas modifier à la main.",
  codecSource: lire("code/codec-cagpoy.js"),
  fonctionsNodeRed, sujetMqtt, config, classes, grafana,
}, null, 1));
console.log(`genere.json : ${Object.keys(config).length} réglages, ${Object.keys(fonctionsNodeRed).length} blocs Node-RED, ${classes.length} classes`);

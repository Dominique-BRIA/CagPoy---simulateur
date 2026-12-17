// Terminal simulé : les commandes du guide de montage, avec des sorties fidèles.
// Linux d'abord (l'équipe travaille sous Ubuntu) ; les commandes Windows sont aussi comprises.
import type { Simulateur } from "./moteur";
import { SOUS_RESEAU } from "./reseau";
import { testsIntegration, testsLogiciels } from "./tests";
import type { Equipement } from "./types";

export interface Attente { type: "mqtt" | "console" | "serie"; depuis: number; reste: number; verbeux?: boolean }
export interface Sortie { lignes: string[]; attente?: Attente; effacer?: boolean }

const CONTENEURS: [string, string, string][] = [
  ["chirpstack-chirpstack-1", "chirpstack/chirpstack:4", "0.0.0.0:8080->8080/tcp"],
  ["chirpstack-chirpstack-gateway-bridge-1", "chirpstack/chirpstack-gateway-bridge:4", "0.0.0.0:1700->1700/udp"],
  ["chirpstack-chirpstack-gateway-bridge-basicstation-1", "chirpstack/chirpstack-gateway-bridge:4", "0.0.0.0:3001->3001/tcp"],
  ["chirpstack-chirpstack-rest-api-1", "chirpstack/chirpstack-rest-api:4", "0.0.0.0:8090->8090/tcp"],
  ["chirpstack-postgres-1", "postgres:14-alpine", "5432/tcp"],
  ["chirpstack-redis-1", "redis:7-alpine", "6379/tcp"],
  ["chirpstack-mosquitto-1", "eclipse-mosquitto:2", "0.0.0.0:1883->1883/tcp"],
  ["chirpstack-cagpoy-db-1", "postgres:15-alpine", "127.0.0.1:5440->5432/tcp"],
  ["chirpstack-grafana-1", "grafana/grafana:latest", "0.0.0.0:3000->3000/tcp"],
];

export function invite(m: Equipement): string {
  return m.type === "serveur" ? "labo@serveur-labo:~/iot-cagpoy$" : m.type === "pcprog" ? "labo@poste-arduino:~/Arduino$" : "etudiant@poste-etudiant:~$";
}

/** Découpe une ligne de commande en respectant les guillemets. */
function mots(ligne: string): string[] {
  const r: string[] = [];
  for (const m of ligne.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) r.push(m[1] ?? m[2] ?? m[3]);
  return r;
}
const inconnue = (c: string) => [`${c} : commande introuvable`];
const PAQUETS: Record<string, string> = { docker: "docker.io", python3: "python3", node: "nodejs", "arduino-cli": "arduino-cli (voir arduino.cc)" };
const absente = (c: string) => [`La commande « ${c} » n'a pas été trouvée, mais peut être installée avec :`, `sudo apt install ${PAQUETS[c] ?? c}`];

export function aide(m: Equipement): string[] {
  const commun = ["  ip a  |  hostname -I           adresse de cet ordinateur", "  ping -c 4 <adresse>           tester la liaison réseau",
    "  curl <url>                    interroger une page (ex. http://192.168.1.10:1880/cagpoy)", "  ls, pwd, whoami, clear",
    "Les commandes Windows sont aussi comprises : ipconfig, dir, cls, demarrer.bat, netsh, python."];
  if (m.type === "pcprog") return ["Commandes disponibles :", "  arduino-cli board list", "  arduino-cli core list", "  arduino-cli lib list",
    "  arduino-cli compile --fqbn <carte> code/cagpoy-noeud", "  arduino-cli upload -p /dev/ttyUSB0 --fqbn <carte> code/cagpoy-noeud",
    "  arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200", "  sudo usermod -aG dialout $USER   accès au port série", ...commun];
  if (m.type !== "serveur") return ["Commandes disponibles :", ...commun];
  return ["Commandes disponibles (celles du guide de montage) :", "  ./demarrer.sh [arreter]       démarrer ou arrêter la pile",
    "  docker ps                     conteneurs en marche", "  docker logs <conteneur> [--tail N]",
    "  docker exec chirpstack-cagpoy-db-1 psql -U cagpoy -d cagpoy -c \"SELECT ...\"",
    "  docker exec chirpstack-mosquitto-1 mosquitto_sub -t \"application/#\" -v -C 1",
    "  sudo systemctl enable --now docker", "  sudo ufw allow 1700/udp  |  sudo ufw status",
    "  node --test essais/tests-unitaires.test.js", "  python3 essais/test_integration.py", ...commun];
}

export function executer(s: Simulateur, machineId: string, ligne: string): Sortie {
  const m = s.eq(machineId)!;
  const a = mots(ligne.trim());
  if (!a.length) return { lignes: [] };
  if (a[0] === "sudo" && a.length > 1) a.shift();
  const [c, ...arg] = a;
  const cmd = c.toLowerCase().replace(/\.exe$/, "");
  if (["aide", "help", "?"].includes(cmd)) return { lignes: aide(m) };
  if (["cls", "clear"].includes(cmd)) return { lignes: [], effacer: true };
  if (cmd === "ipconfig") return { lignes: ipconfig(s, m) };
  if ((cmd === "ip" && /^a(ddr(ess)?)?$/.test(arg[0] ?? "")) || cmd === "ifconfig") return { lignes: ipLinux(s, m, cmd) };
  if (cmd === "hostname") return { lignes: [arg[0] === "-I" ? (s.ipDe(m.id).ip ?? "") : nomMachine(m)] };
  if (cmd === "whoami") return { lignes: [m.type === "poste" ? "etudiant" : "labo"] };
  if (cmd === "pwd") return { lignes: [repertoire(m)] };
  if (cmd === "ping") {
    const ip = arg.filter((x, i) => !x.startsWith("-") && arg[i - 1] !== "-c" && arg[i - 1] !== "-n")[0] ?? "";
    if (arg.includes("-n")) return { lignes: ping(s, m, ip) };     // syntaxe Windows
    return { lignes: pingLinux(s, m, ip, arg.includes("-c") ? Number(arg[arg.indexOf("-c") + 1]) || 4 : 4) };
  }
  if (cmd === "curl") return { lignes: curl(s, m, arg.find(x => /^https?:|^\d|^localhost/.test(x)) ?? "") };
  if (m.type === "pcprog") return arduino(s, m, cmd, arg);
  if (m.type !== "serveur") return { lignes: inconnue(c) };

  const cf = m.config;
  if (cmd === "ls" || cmd === "dir") return { lignes: cf.projetCopie ? ["chirpstack  code  demarrer.bat  demarrer.sh  demonstration.ps1  document  essais  installation  ml  nodered  simulateur"] : ["ls: impossible d'accéder à '.': Aucun fichier ou dossier de ce type"] };
  if (cmd === "bash" && /demarrer\.sh$/.test(arg[0] ?? "")) return executer(s, machineId, ["./demarrer.sh", ...arg.slice(1)].join(" "));
  if (cmd === "demarrer.bat" || cmd === "./demarrer.sh" || cmd === "demarrer") {
    const avant = (s.serveurConsole.get(m.id) ?? []).length;
    if (arg[0] === "arreter") s.arreterPile(m.id); else s.lancerPile(m.id);
    const lignes = (s.serveurConsole.get(m.id) ?? []).slice(avant).filter(l => !l.startsWith("> "));
    const enCours = s.etatPile(m.id) === "demarrage";
    return { lignes, attente: enCours ? { type: "console", depuis: (s.serveurConsole.get(m.id) ?? []).length, reste: 99 } : undefined };
  }
  if (cmd === "docker") {
    if (!cf.docker) return { lignes: absente("docker") };
    if (!cf.serviceDocker) return { lignes: ["Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?"] };
    const lancee = s.etatPile(m.id) !== "arretee";
    if (arg[0] === "ps") {
      const t = ["CONTAINER ID   IMAGE                                   STATUS          PORTS                       NAMES"];
      if (lancee) for (const [n, i, p] of CONTENEURS) t.push(`${hash(n)}   ${i.padEnd(39)} Up ${s.etatPile(m.id) === "lancee" ? "2 minutes " : "5 seconds "}   ${p.padEnd(27)} ${n}`);
      return { lignes: t };
    }
    if (arg[0] === "logs") return { lignes: logs(s, m, arg[1] ?? "", Number(arg[arg.indexOf("--tail") + 1]) || 20) };
    if (arg[0] === "exec") {
      const cible = arg.find(x => x.startsWith("chirpstack-")) ?? "";
      if (!lancee) return { lignes: [`Error response from daemon: container ${cible} is not running`] };
      if (cible === "chirpstack-cagpoy-db-1" && arg.includes("psql")) {
        const i = arg.indexOf("-c");
        return { lignes: i > 0 && arg[i + 1] ? sql(s, arg[i + 1]) : ["psql (15) — ajouter -c \"requête\" pour exécuter une requête."] };
      }
      if (cible === "chirpstack-cagpoy-db-1" && arg.includes("pg_dump")) return { lignes: ["(sauvegarde de la base écrite sur la sortie : rediriger vers un fichier .dump)"] };
      if (cible === "chirpstack-mosquitto-1" && arg.includes("mosquitto_sub")) {
        const n = arg.includes("-C") ? Number(arg[arg.indexOf("-C") + 1]) || 1 : 99;
        return { lignes: [], attente: { type: "mqtt", depuis: s.mqtt.length ? s.mqtt[0].t : 0, reste: n, verbeux: arg.includes("-v") } };
      }
      return { lignes: [`(commande non simulée dans ${cible || "ce conteneur"})`] };
    }
    return { lignes: ["Usage : docker ps | docker logs <conteneur> | docker exec <conteneur> <commande>"] };
  }
  if (cmd === "netsh") {
    const t = ligne.toLowerCase();
    const proto = (t.match(/protocol=(udp|tcp)/) || [])[1];
    const ports = (t.match(/localport=([\d,]+)/) || [])[1];
    if (!t.includes("add rule") || !proto || !ports) return { lignes: ["La syntaxe de la commande n'est pas correcte."] };
    for (const p of ports.split(",")) cf.pareFeu[`${p}/${proto}`] = true;
    s.modifie();
    return { lignes: ["Ok.", ""] };
  }
  if (cmd === "ufw") {
    if (ligne.trim().split(/\s+/)[0] !== "sudo") return { lignes: ["ERROR: You need to be root to run this script"] };
    if (arg[0] === "status") {
      const ouverts = Object.entries(cf.pareFeu as Record<string, boolean>).filter(([, v]) => v).map(([p]) => p);
      return { lignes: ["Status: active", "", "To                         Action      From", "--                         ------      ----",
        ...ouverts.map(p => `${p.padEnd(26)} ALLOW       Anywhere`)] };
    }
    if (arg[0] === "allow" || arg[0] === "deny") {
      const r = (arg[1] ?? "").match(/^(\d+)\/(udp|tcp)$/i);
      if (!r) return { lignes: ["ERROR: Wrong number of arguments"] };
      cf.pareFeu[`${r[1]}/${r[2].toLowerCase()}`] = arg[0] === "allow";
      s.modifie();
      return { lignes: ["Rule added", "Rule added (v6)"] };
    }
    if (arg[0] === "enable") return { lignes: ["Firewall is active and enabled on system startup"] };
    return { lignes: ["Usage : sudo ufw allow <port>/<udp|tcp> | sudo ufw status"] };
  }
  if (cmd === "systemctl" && arg.includes("docker") && /^(start|enable|restart)$/.test(arg[0] ?? "")) {
    if (!cf.docker) return { lignes: ["Failed to start docker.service: Unit docker.service not found."] };
    cf.serviceDocker = true; s.modifie();
    return { lignes: arg.includes("enable") ? ["Created symlink /etc/systemd/system/multi-user.target.wants/docker.service → /lib/systemd/system/docker.service."] : [] };
  }
  if (cmd === "systemctl" && arg.includes("docker")) {
    if (!cf.docker) return { lignes: ["Unit docker.service could not be found."] };
    const actif = cf.serviceDocker;
    return { lignes: ["● docker.service - Docker Application Container Engine", `     Active: ${actif ? "active (running)" : "failed (Result: exit-code)"}`,
      ...(actif ? [] : ["Démarrer : sudo systemctl enable --now docker"])] };
  }
  if (cmd === "node" && arg.includes("--test")) {
    const r = testsLogiciels();
    return { lignes: [...r.map(x => `${x.ok ? "✔" : "✖"} ${x.titre}`), `ℹ tests ${r.length}`, `ℹ pass ${r.filter(x => x.ok).length}`, `ℹ fail ${r.filter(x => !x.ok).length}`] };
  }
  if (/^(python3?|py)$/.test(cmd) && arg.some(x => x.includes("test_integration"))) {
    if (!cf.python) return { lignes: absente("python3") };
    return { lignes: testsIntegration(s).lignes };
  }
  return { lignes: inconnue(c) };
}

/** Lignes à afficher quand ce qu'on attend est arrivé (mosquitto_sub, lanceur, moniteur). */
export function suite(s: Simulateur, machineId: string, at: Attente): { lignes: string[]; fini: boolean; attente: Attente } {
  if (at.type === "mqtt") {
    const nouveaux = s.mqtt.filter(x => x.t > at.depuis).reverse().slice(0, at.reste);
    if (!nouveaux.length) return { lignes: [], fini: false, attente: at };
    const lignes = nouveaux.map(x => (at.verbeux ? x.sujet + " " : "") + `{"deviceInfo":{…},"fCnt":…,"object":{…}} (${x.taille} octets)`);
    const reste = at.reste - nouveaux.length;
    return { lignes, fini: reste <= 0, attente: { ...at, depuis: nouveaux[nouveaux.length - 1].t, reste } };
  }
  if (at.type === "console") {
    const l = s.serveurConsole.get(machineId) ?? [];
    const nouvelles = l.slice(at.depuis);
    const fini = nouvelles.some(x => x.startsWith("CagPoY est demarre")) || s.etatPile(machineId) !== "demarrage";
    return { lignes: nouvelles, fini, attente: { ...at, depuis: l.length } };
  }
  const h = s.montage.equipements.find(e => e.type === "heltec");
  const l = h ? s.serie.get(h.id) ?? [] : [];
  return { lignes: l.slice(at.depuis), fini: false, attente: { ...at, depuis: l.length } };
}

/* ---------------------------------------------------------------- outils */
const hash = (n: string) => Array.from(n).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(12, "0").slice(0, 12);

function ipconfig(s: Simulateur, m: Equipement): string[] {
  const w = s.ipDe(m.id);
  if (!w.connecte) return ["Carte réseau sans fil Wi-Fi :", "", "   Statut du média. . . . . . . . . . . . : Média déconnecté"];
  return ["Carte réseau sans fil Wi-Fi :", "", `   Adresse IPv4. . . . . . . . . . . . . .: ${w.ip}`, "   Masque de sous-réseau. . . . . . . . . : 255.255.255.0",
    `   Passerelle par défaut. . . . . . . . . : ${SOUS_RESEAU}1`];
}

const nomMachine = (m: Equipement) => m.type === "serveur" ? "serveur-labo" : m.type === "pcprog" ? "poste-arduino" : "poste-etudiant";
const repertoire = (m: Equipement) => m.type === "serveur" ? "/home/labo/iot-cagpoy" : m.type === "pcprog" ? "/home/labo/Arduino" : "/home/etudiant";

function ipLinux(s: Simulateur, m: Equipement, cmd: string): string[] {
  const w = s.ipDe(m.id);
  const mac = (m.cache.mac ?? "00:00:00:00:00:00").toLowerCase();
  if (cmd === "ifconfig") return w.connecte
    ? ["wlan0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500", `        inet ${w.ip}  netmask 255.255.255.0  broadcast ${SOUS_RESEAU}255`, `        ether ${mac}  txqueuelen 1000  (Ethernet)`]
    : ["wlan0: flags=4099<UP,BROADCAST,MULTICAST>  mtu 1500", `        ether ${mac}  txqueuelen 1000  (Ethernet)`];
  return ["1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN", "    inet 127.0.0.1/8 scope host lo",
    `2: wlan0: <BROADCAST,MULTICAST${w.connecte ? ",UP,LOWER_UP" : ""}> mtu 1500 state ${w.connecte ? "UP" : "DOWN"}`, `    link/ether ${mac} brd ff:ff:ff:ff:ff:ff`,
    ...(w.connecte ? [`    inet ${w.ip}/24 brd ${SOUS_RESEAU}255 scope global dynamic wlan0`] : [])];
}

function pingLinux(s: Simulateur, m: Equipement, ip: string, n: number): string[] {
  if (!ip) return ["ping: usage error: Destination address required"];
  if (!s.ipDe(m.id).connecte) return ["ping: connect: Network is unreachable"];
  const cible = ip === `${SOUS_RESEAU}1` || s.montage.equipements.some(e => ["serveur", "passerelle", "poste"].includes(e.type) && s.ipDe(e.id).ip === ip);
  const k = Math.min(n, 10);
  const l = [`PING ${ip} (${ip}) 56(84) bytes of data.`];
  if (cible) for (let i = 1; i <= k; i++) l.push(`64 bytes from ${ip}: icmp_seq=${i} ttl=64 time=${(1.8 + i * 0.7).toFixed(1)} ms`);
  else l.push(`From ${s.ipDe(m.id).ip} icmp_seq=1 Destination Host Unreachable`);
  l.push("", `--- ${ip} ping statistics ---`, `${k} packets transmitted, ${cible ? k : 0} received, ${cible ? 0 : 100}% packet loss`);
  return l;
}

function ping(s: Simulateur, m: Equipement, ip: string): string[] {
  if (!ip) return ["Usage : ping <adresse>"];
  const w = s.ipDe(m.id);
  if (!w.connecte) return ["La requête Ping n'a pas pu trouver l'hôte. Vérifiez le nom et essayez à nouveau."];
  const cible = ip === `${SOUS_RESEAU}1` || s.montage.equipements.some(e => ["serveur", "passerelle", "poste"].includes(e.type) && s.ipDe(e.id).ip === ip);
  const l = [`Envoi d'une requête 'Ping'  ${ip} avec 32 octets de données :`];
  for (let i = 0; i < 4; i++) l.push(cible ? `Réponse de ${ip} : octets=32 temps=${2 + i} ms TTL=64` : "Délai d'attente de la demande dépassé.");
  l.push("", `Statistiques Ping pour ${ip}:`, `    Paquets : envoyés = 4, reçus = ${cible ? 4 : 0}, perdus = ${cible ? 0 : 4} (${cible ? 0 : 100}% de perte)`);
  return l;
}

function curl(s: Simulateur, m: Equipement, url: string): string[] {
  if (!url) return ["curl: aucune adresse donnée"];
  const p = s.ouvrir(m.id, url);
  if (!p.ok) return [p.code === "ERR_CONNECTION_REFUSED" ? `curl: (7) Failed to connect to ${url.replace(/^https?:\/\//, "")} : Connection refused`
    : p.code === "ERR_CONNECTION_TIMED_OUT" ? `curl: (28) Failed to connect : Timed out` : `curl: (6) ${p.message}`];
  return ["HTTP/1.1 200 OK", `(${p.titre})`];
}

function logs(s: Simulateur, m: Equipement, nom: string, n: number): string[] {
  if (!CONTENEURS.some(c => c[0] === nom)) return [`Error response from daemon: No such container: ${nom}`];
  if (s.etatPile(m.id) === "arretee") return ["(conteneur arrêté)"];
  const t = new Date(s.temps).toISOString();
  if (nom === "chirpstack-chirpstack-1") return (s.csJournal.length ? s.csJournal : [`${t} INFO chirpstack: Starting ChirpStack LoRaWAN Network Server`]).slice(0, n).reverse();
  if (nom === "chirpstack-chirpstack-gateway-bridge-1") return [`time="${t}" level=info msg="backend/semtechudp: starting gateway udp listener" addr="0.0.0.0:1700"`];
  if (nom === "chirpstack-mosquitto-1") return [`${Math.floor(s.temps / 1000)}: mosquitto version 2.0 running`, ...s.mqtt.slice(0, n).map(x => `${Math.floor(x.t / 1000)}: Received PUBLISH (${x.taille} bytes) on ${x.sujet}`)];
  if (nom === "chirpstack-cagpoy-db-1") return [`${t} LOG:  database system is ready to accept connections`];
  if (nom === "chirpstack-grafana-1") return [`logger=http.server t=${t} level=info msg="HTTP Server Listen" address=[::]:3000 protocol=http`];
  return [`${t} (aucun message)`];
}

/* ---------------------------------------------------- psql (requêtes du guide) */
function tableau(colonnes: string[], lignes: unknown[][]): string[] {
  const txt = (v: unknown) => v === null || v === undefined ? "" : Array.isArray(v) ? `{${v.join(",")}}` : String(v);
  const larg = colonnes.map((c, i) => Math.max(c.length, ...lignes.map(l => txt(l[i]).length)));
  return [" " + colonnes.map((c, i) => c.padEnd(larg[i])).join(" | "), "-" + larg.map(l => "-".repeat(l)).join("-+-") + "-",
    ...lignes.map(l => " " + l.map((v, i) => txt(v).padEnd(larg[i])).join(" | ")), `(${lignes.length} ligne${lignes.length > 1 ? "s" : ""})`];
}

export function sql(s: Simulateur, requete: string): string[] {
  const q = requete.trim().replace(/;$/, "");
  const b = s.base;
  const tables: Record<string, Record<string, unknown>[]> = {
    mesures: b.mesures as unknown as Record<string, unknown>[], anomalies: b.anomalies as unknown as Record<string, unknown>[],
    noeuds: b.noeuds as unknown as Record<string, unknown>[], v_etat_noeuds: b.etatNoeuds(s.temps) as unknown as Record<string, unknown>[],
  };
  let m = q.match(/^select\s+count\(\*\)\s+from\s+(\w+)$/i);
  if (m && tables[m[1]]) return tableau(["count"], [[tables[m[1]].length]]);
  m = q.match(/^select\s+(.+?)\s+from\s+(\w+)(?:\s+order\s+by\s+(\w+)(\s+desc)?)?(?:\s+limit\s+(\d+))?$/i);
  if (m && tables[m[2]]) {
    let lignes = [...tables[m[2]]];
    if (m[3]) { const k = m[3]; lignes.sort((x, y) => String(x[k]).localeCompare(String(y[k]))); if (m[4]) lignes.reverse(); }
    if (m[5]) lignes = lignes.slice(0, Number(m[5]));
    const cols = m[1].trim() === "*" ? Object.keys(lignes[0] ?? tables[m[2]][0] ?? { "(vide)": "" }) : m[1].split(",").map(x => x.trim());
    const absentes = cols.filter(c => lignes.length && !(c in lignes[0]));
    if (absentes.length) return [`ERREUR:  la colonne « ${absentes[0]} » n'existe pas`];
    return tableau(cols, lignes.map(l => cols.map(c => l[c])));
  }
  m = q.match(/^update\s+noeuds\s+set\s+(.+?)\s+where\s+(nom|dev_eui)\s*=\s*'([^']+)'$/i);
  if (m) {
    const n = b.noeuds.find(x => (x as any)[m![2]] === m![3]);
    if (!n) return ["UPDATE 0"];
    for (const [, k, v] of m[1].matchAll(/(\w+)\s*=\s*('[^']*'|[-\d.]+)/g)) {
      if (!["lieu", "latitude", "longitude", "installe_le"].includes(k)) return [`ERREUR:  la colonne « ${k} » de la relation « noeuds » n'existe pas`];
      (n as any)[k] = v.startsWith("'") ? v.slice(1, -1) : Number(v);
    }
    s.notifier();
    return ["UPDATE 1"];
  }
  return ["ERREUR:  le simulateur ne reconnaît que les requêtes du guide de montage :",
    "  SELECT count(*) FROM mesures | anomalies | noeuds",
    "  SELECT colonnes FROM mesures [ORDER BY horodatage DESC] [LIMIT n]",
    "  SELECT * FROM v_etat_noeuds",
    "  UPDATE noeuds SET lieu = '…', latitude = …, longitude = … WHERE nom = '…'"];
}

/* -------------------------------------------------------------- arduino-cli */
function arduino(s: Simulateur, pc: Equipement, cmd: string, arg: string[]): Sortie {
  if (cmd === "usermod" && arg.includes("dialout")) { pc.config.pilote = true; s.modifie(); return { lignes: ["(se déconnecter puis se reconnecter pour que le groupe dialout s'applique)"] }; }
  if (cmd !== "arduino-cli") return { lignes: inconnue(cmd) };
  if (!pc.config.ide) return { lignes: absente("arduino-cli") };
  const cable = s.montage.cables.find(c => (c.a.eq === pc.id && c.a.br === "USB") || (c.b.eq === pc.id && c.b.br === "USB"));
  const carteId = cable ? (cable.a.eq === pc.id ? cable.b.eq : cable.a.eq) : undefined;
  const port = carteId ? "/dev/ttyUSB0" : null;
  const [sous] = arg;
  if (sous === "board" && arg[1] === "list") return { lignes: ["Port Protocol Type              Board Name FQBN Core", ...(port ? ["/dev/ttyUSB0 serial    Serial Port (USB) Unknown"] : [])] };
  if (sous === "core" && arg[1] === "list") return { lignes: ["ID                 Installé Latest Name", ...(pc.config.paquetHeltec ? [`Heltec-esp32:esp32 ${pc.config.paquetHeltec}    3.3.8  Heltec ESP32 Series Arduino Develop Environment`] : [])] };
  if (sous === "lib" && arg[1] === "list") return { lignes: ["Name                Installé", ...(pc.config.radiolib ? [`RadioLib            ${pc.config.radiolib}`] : []), ...(pc.config.bme ? ["Adafruit BME280 Library 2.3.0"] : [])] };
  if (sous === "compile" || sous === "upload") {
    const fqbn = arg[arg.indexOf("--fqbn") + 1];
    if (!arg.includes("--fqbn") || !fqbn) return { lignes: ["Error during build: Can't open sketch: missing FQBN (--fqbn)"] };
    if (sous === "upload" && !port) return { lignes: ["Error during Upload: Failed uploading: no upload port provided"] };
    if (!carteId) return { lignes: ["Error during Upload: aucune carte reliée en USB"] };
    const avant = pc.config.carte;
    pc.config.carte = fqbn;
    const r = s.televerser(carteId);
    if (sous === "compile") pc.config.carte = avant;
    return { lignes: sous === "compile" ? r.journal.filter(l => !/esptool|Writing|Hash|Hard reset|Chip is|Connecting/.test(l)) : r.journal };
  }
  if (sous === "monitor") {
    if (!port) return { lignes: ["Error opening serial port: no such port"] };
    if (!pc.config.pilote) return { lignes: ["Error opening serial port '/dev/ttyUSB0': Permission denied"] };
    const l = s.serie.get(carteId!) ?? [];
    return { lignes: ["Monitor port settings:", "  baudrate=115200", "Connecting to /dev/ttyUSB0. Press CTRL-C to exit.", ...l.slice(-15)], attente: { type: "serie", depuis: l.length, reste: 9999 } };
  }
  return { lignes: ["Usage : arduino-cli board list | core list | lib list | compile | upload | monitor"] };
}

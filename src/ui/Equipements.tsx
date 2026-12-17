// Panneaux de configuration des équipements (hors carte et serveur) et navigateur du poste.
import { Gauge, Globe, Plus, RefreshCw, Trash2, WifiOff } from "lucide-react";
import { useState } from "react";
import { OPTIONS } from "../simulation/catalogue";
import type { PageNavigateur } from "../simulation/moteur";
import type { Equipement } from "../simulation/types";
import { Case, Choix, Etat, Nombre, Texte } from "./champs";
import { heureYaounde } from "./heure";
import { useSim } from "./contexte";

function Multimetre({ eq, br, libelle }: { eq: Equipement; br: string; libelle: string }) {
  const sim = useSim();
  const [m, setM] = useState<string | null>(null);
  return (
    <div className="pile">
      <button className="btn" onClick={() => setM(sim.mesurer(eq.id, br))}><Gauge size={15} />{libelle}</button>
      {m && <div className="mesure"><Gauge size={13} aria-hidden="true" /> {m}</div>}
    </div>
  );
}

export function Passerelle({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const c = eq.config;
  const w = sim.ipDe(eq.id);
  return (
    <div className="pile">
      <div className="bloc"><span className="doux">Étiquette sous l'appareil :</span> Gateway ID <strong className="mono">{eq.cache.eui}</strong></div>
      <Case obj={c} cle="alimentee" libelle="Alimentation branchée" />
      <div className="ligne">{w.connecte ? <Etat genre="ok">Wi-Fi · {w.ip}</Etat> : <Etat genre="neutre">Wi-Fi : {w.raison}</Etat>}</div>
      <div className="grille-2">
        <Texte obj={c} cle="ssid" libelle="Réseau Wi-Fi (SSID)" />
        <Texte obj={c} cle="motDePasse" libelle="Mot de passe Wi-Fi" />
        <Choix obj={c} cle="frequence" libelle="Plan de fréquences" options={OPTIONS.frequencesPasserelle} />
        <Choix obj={c} cle="protocole" libelle="Protocole vers le serveur" options={OPTIONS.protocoles} />
      </div>
      <Texte obj={c} cle="serveur" libelle={c.protocole === "Basic Station" ? "Adresse du serveur (ws://IP:3001)" : "Adresse IP du serveur"} mono />
      {c.protocole === "Semtech UDP" && (
        <div className="grille-2">
          <Nombre obj={c} cle="portMontant" libelle="Port montant" />
          <Nombre obj={c} cle="portDescendant" libelle="Port descendant" />
        </div>)}
    </div>
  );
}

export function Routeur({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const c = eq.config;
  const [mac, setMac] = useState("");
  const [ip, setIp] = useState("192.168.1.10");
  const appareils = sim.montage.equipements.filter(e => ["serveur", "passerelle", "poste"].includes(e.type));
  return (
    <div className="pile">
      <div className="grille-2">
        <Texte obj={c} cle="ssid" libelle="Nom du réseau (SSID)" />
        <Texte obj={c} cle="motDePasse" libelle="Mot de passe" />
      </div>
      <p className="faible">Réseau 192.168.1.0/24. Le DHCP distribue les adresses 192.168.1.100 à 199.</p>
      <h4 className="section-titre">Réservations DHCP (adresse toujours identique)</h4>
      {(c.reservations as { mac: string; ip: string }[]).map((r, i) => (
        <div key={i} className="ligne entre bloc"><span className="mono">{r.mac} → {r.ip}</span>
          <button className="btn discret btn-icone petit" aria-label="Supprimer" title="Supprimer" onClick={() => { c.reservations.splice(i, 1); sim.modifie(); }}><Trash2 size={14} /></button></div>
      ))}
      <div className="grille-2">
        <label className="champ"><span>Appareil</span>
          <select value={mac} onChange={e => setMac(e.target.value)}><option value="">Choisir…</option>
            {appareils.map(a => <option key={a.id} value={a.cache.mac}>{a.nom} ({a.cache.mac})</option>)}</select></label>
        <label className="champ"><span>Adresse réservée</span><input type="text" className="mono" value={ip} onChange={e => setIp(e.target.value)} /></label>
      </div>
      <button className="btn" disabled={!mac} onClick={() => { c.reservations.push({ mac, ip }); setMac(""); sim.modifie(); }}><Plus size={15} />Réserver</button>
    </div>
  );
}

export function PosteProgrammation({ eq }: { eq: Equipement }) {
  const c = eq.config;
  return (
    <div className="pile">
      <Case obj={c} cle="ide" libelle="Outil Arduino installé" />
      <Case obj={c} cle="pilote" libelle="Pilote USB-série (CP210x) installé" />
      <Choix obj={c} cle="paquetHeltec" libelle="Paquet de cartes Heltec ESP32" options={[["", "(non installé)"], ["3.3.8", "3.3.8"]]} />
      <Choix obj={c} cle="radiolib" libelle="Bibliothèque RadioLib" options={OPTIONS.radiolib.map(v => [v, v || "(non installée)"] as [string, string])} />
      <Case obj={c} cle="bme" libelle="Bibliothèque Adafruit BME280 installée" />
      <Choix obj={c} cle="carte" libelle="Outils → Carte" options={[["", "(aucune)"], ...OPTIONS.cartes]} />
      <p className="faible">Relier ce poste à la carte par un câble USB (onglet Câblage), puis téléverser depuis l'onglet Programme de la carte.</p>
    </div>
  );
}

export function Batterie({ eq }: { eq: Equipement }) {
  return (
    <div className="pile">
      <p className="doux">10 000 mAh, une cellule Li-ion. Le fil rouge du connecteur n'est pas forcément le « + » : à mesurer avant de brancher.</p>
      <Multimetre eq={eq} br="+" libelle="Mesurer le connecteur au multimètre" />
      <Case obj={eq.config} cle="connecteurRetourne" libelle="Connecteur retourné (fils inversés à la main)" />
    </div>
  );
}

export function Mt3608({ eq }: { eq: Equipement }) {
  const sim = useSim();
  return (
    <div className="pile">
      <p className="doux">La vis du potentiomètre règle la tension de sortie. Seul le multimètre dit où l'on en est.</p>
      <label className="champ"><span>Vis du potentiomètre</span>
        <input type="range" min={0} max={100} step={0.02} value={eq.config.potentiometre}
          onChange={e => { eq.config.potentiometre = Number(e.target.value); sim.modifie(); }} aria-label="Position de la vis du potentiomètre" />
        <small>Faire glisser, puis mesurer.</small>
      </label>
      <MesureDirecte eq={eq} />
    </div>
  );
}
function MesureDirecte({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const [on, setOn] = useState(false);
  return (
    <div className="pile">
      <button className={"btn" + (on ? " actif" : "")} onClick={() => setOn(!on)}><Gauge size={15} />{on ? "Multimètre branché sur OUT+ / OUT−" : "Brancher le multimètre sur la sortie"}</button>
      {on && <div className="mesure grande"><Gauge size={15} aria-hidden="true" /> {sim.mesurer(eq.id, "OUT+")}</div>}
    </div>
  );
}

export function Interrupteur({ eq }: { eq: Equipement }) {
  return (
    <div className="pile">
      <p className="doux">Montage : source de l'IRLML6402 au +5 V (IN), drain vers l'OPC (OUT), grille commandée par un NPN dont la base reçoit le GPIO par 2,2 kΩ.</p>
      <Case obj={eq.config} cle="resistanceGrille" libelle="Résistance de 100 kΩ entre grille et source montée" />
      <Multimetre eq={eq} br="OUT" libelle="Mesurer la sortie OUT" />
    </div>
  );
}

export function Antenne({ eq }: { eq: Equipement }) {
  return <div className="pile"><Choix obj={eq.config} cle="frequence" libelle="Antenne prévue pour" options={OPTIONS.frequencesAntenne} /></div>;
}

/* ------------------------------------------------------------ navigateur */
export function Navigateur({ eq }: { eq: Equipement }) {
  const sim = useSim();
  const [url, setUrl] = useState<string>(eq.config.url);
  const [page, setPage] = useState<PageNavigateur | null>(null);
  const [adresse, setAdresse] = useState("");
  const ouvrir = (u = url) => { eq.config.url = u; setAdresse(u); setPage(sim.ouvrir(eq.id, u)); };
  const w = sim.ipDe(eq.id);
  const ip = sim.montage.equipements.find(e => e.type === "serveur") ? sim.ipDe(sim.montage.equipements.find(e => e.type === "serveur")!.id).ip ?? "192.168.1.10" : "192.168.1.10";
  return (
    <div className="pile">
      {eq.type === "poste" && (
        <div className="grille-2">
          <Texte obj={eq.config} cle="ssid" libelle="Réseau Wi-Fi (SSID)" />
          <Texte obj={eq.config} cle="motDePasse" libelle="Mot de passe Wi-Fi" />
        </div>)}
      {eq.type === "poste" && <div className="ligne">{w.connecte ? <Etat genre="ok">Wi-Fi · {w.ip}</Etat> : <Etat genre="neutre">{w.raison}</Etat>}</div>}
      <div className="barre-url">
        <Globe size={15} aria-hidden="true" />
        <input type="text" className="mono" value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === "Enter" && ouvrir()} aria-label="Adresse" />
        <button className="btn petit" onClick={() => ouvrir()}><RefreshCw size={14} />Ouvrir</button>
      </div>
      <div className="ligne" style={{ flexWrap: "wrap" }}>
        {[["Page CagPoY", `:1880/cagpoy`], ["Grafana", ":3000"], ["ChirpStack", ":8080"], ["Node-RED", ":1880"], ["Export CSV", ":1880/export.csv"]].map(([n, s]) =>
          <button key={n} className="btn petit discret" onClick={() => { const u = `http://${ip}${s}`; setUrl(u); ouvrir(u); }}>{n}</button>)}
      </div>
      {page && <Page page={page} adresse={adresse} />}
    </div>
  );
}

function Page({ page, adresse }: { page: PageNavigateur; adresse: string }) {
  const sim = useSim();
  if (!page.ok) return (
    <div className="page-erreur">
      <WifiOff size={36} strokeWidth={1.5} aria-hidden="true" />
      <h3>Ce site est inaccessible</h3>
      <p>{page.message}</p>
      <p className="mono faible">{page.code}</p>
    </div>);
  const b = sim.base;
  const etats = b.etatNoeuds(sim.temps);
  const serveur = sim.montage.equipements.find(e => e.type === "serveur")!;
  return (
    <div className="page">
      <div className="page-titre">{page.titre}<span className="mono faible"> · {adresse}</span></div>
      {page.type === "cagpoy" || page.type === "grafana" ? (
        <div className="pile">
          <table className="tableau"><thead><tr><th>Nœud</th><th>État</th><th>Dernière mesure</th><th>Batterie</th><th>RSSI</th><th>24 h</th></tr></thead>
            <tbody>{etats.length === 0 ? <tr><td colSpan={6} className="vide">Aucun nœud n'a encore émis.</td></tr> : etats.map(e => (
              <tr key={e.dev_eui}><td>{e.nom}</td><td><Etat genre={e.etat === "en service" ? "ok" : e.etat === "batterie faible" ? "attention" : "erreur"}>{e.etat}</Etat></td>
                <td className="num">{e.minutes_depuis === null ? "–" : e.minutes_depuis < 1 ? "À l'instant" : `Il y a ${e.minutes_depuis} min`}</td>
                <td className="num">{e.batterie_v?.toFixed(2) ?? "–"} V</td><td className="num">{e.rssi ?? "–"} dBm</td><td className="num">{e.mesures_24h} / 96</td></tr>))}</tbody></table>
          <Courbe titre="Température (°C)" points={b.mesures.filter(m => m.temperature !== null).map(m => [Date.parse(m.horodatage), m.temperature!])} />
          <Courbe titre="Particules ≥ 10 µm (par m³)" points={b.mesures.filter(m => m.concentrations).map(m => [Date.parse(m.horodatage), b.categories(m)["4. ≥ 10 µm"] ?? 0])} />
          {page.type === "grafana" && <p className="faible">Le tableau de bord réel compte 10 panneaux ; le simulateur en montre les principaux.</p>}
        </div>
      ) : page.type === "nodered" ? (
        <div className="pile">
          <p className="doux">Flux CagPoY : réception MQTT et HTTP → contrôler → mettre en forme → enregistrer la mesure ; défauts signalés ; silences ; export CSV.</p>
          <div className="console" style={{ maxHeight: 260 }}>{sim.debugNodeRed.length ? sim.debugNodeRed.slice(0, 40).map(d => `${heureYaounde(d.t)}  [${d.nom}]  ${d.texte}`).join("\n") : "(onglet Débogage vide)"}</div>
        </div>
      ) : page.type === "chirpstack" ? (
        <div className="pile">
          {!serveur.config.chirpstack.motDePasseChange && <div className="bandeau attention">Connecté avec admin / admin : changer ce mot de passe.</div>}
          <p><strong>{serveur.config.chirpstack.passerelles.length}</strong> passerelle(s), <strong>{serveur.config.chirpstack.applications.reduce((n: number, a: any) => n + a.appareils.length, 0)}</strong> appareil(s). Le détail se règle dans l'onglet ChirpStack du serveur.</p>
          <div className="console" style={{ maxHeight: 200 }}>{sim.csJournal.length ? sim.csJournal.slice(0, 30).join("\n") : "(journal vide)"}</div>
        </div>
      ) : (
        <div className="console" style={{ maxHeight: 260 }}>{"horodatage;nom;dev_eui;temperature;humidite;pression;batterie_v\n" + b.mesures.slice(-20).map(m =>
          [m.horodatage, b.noeuds.find(n => n.dev_eui === m.dev_eui)?.nom, m.dev_eui, m.temperature?.toFixed(2).replace(".", ","), m.humidite?.toFixed(1).replace(".", ","), m.pression?.toFixed(1).replace(".", ","), m.batterie_v?.toFixed(3).replace(".", ",")].join(";")).join("\n")}</div>
      )}
    </div>
  );
}

function Courbe({ titre, points }: { titre: string; points: [number, number][] }) {
  if (points.length < 2) return <div className="bloc"><strong>{titre}</strong><p className="vide">Pas encore assez de mesures.</p></div>;
  const W = 520, H = 120, g = 40, d = 8, h = 10, b = 18;
  const t0 = points[0][0], t1 = points[points.length - 1][0];
  const vmin = Math.min(...points.map(p => p[1])), vmax = Math.max(...points.map(p => p[1]));
  const X = (t: number) => g + ((t - t0) / Math.max(t1 - t0, 1)) * (W - g - d);
  const Y = (v: number) => H - b - ((v - vmin) / Math.max(vmax - vmin, 1e-9)) * (H - b - h);
  return (
    <div className="bloc">
      <strong>{titre}</strong>
      <svg viewBox={`0 0 ${W} ${H}`} className="courbe" role="img" aria-label={titre}>
        <line x1={g} x2={W - d} y1={H - b} y2={H - b} className="axe" />
        <text x={g - 6} y={Y(vmax) + 4} textAnchor="end">{vmax.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</text>
        <text x={g - 6} y={Y(vmin) + 4} textAnchor="end">{vmin.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</text>
        <polyline points={points.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")} />
      </svg>
    </div>
  );
}

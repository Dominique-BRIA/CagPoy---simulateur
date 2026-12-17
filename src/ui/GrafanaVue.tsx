// Vue Grafana : les panneaux v1 du vrai tableau de bord, avec leur requête SQL réelle et développée.
import { Code } from "lucide-react";
import { useState } from "react";
import { PROJET } from "../projet/projet";
import type { LigneMesure } from "../simulation/base";
import { Etat } from "./champs";
import { useSim } from "./contexte";
import { heureYaounde } from "./heure";

const PERIODES: [string, string, number][] = [["now-1h", "Dernière heure", 3600e3], ["now-6h", "6 dernières heures", 6 * 3600e3],
  ["now-24h", "24 dernières heures", 864e5], ["now-3d", "3 derniers jours", 3 * 864e5]];
/** Panneaux de la v2 (estimation du pollen par apprentissage) : non affichés. */
const V2 = (sql: string) => /v_predictions|modeles/.test(sql);

export function GrafanaVue() {
  const sim = useSim();
  const [periode, setPeriode] = useState(PROJET.grafana.periode.from || "now-3d");
  const [noeud, setNoeud] = useState("");
  const duree = PERIODES.find(p => p[0] === periode)?.[2] ?? 3 * 864e5;
  const fin = sim.temps, debut = fin - duree;
  const b = sim.base;
  const noms = b.noeuds.map(n => n.nom);
  const choisis = noeud ? [noeud] : noms;
  const nomDe = (eui: string) => b.noeuds.find(n => n.dev_eui === eui)?.nom ?? eui;
  const mes = b.mesures.filter(m => { const t = Date.parse(m.horodatage); return t >= debut && t <= fin && choisis.includes(nomDe(m.dev_eui)); });
  const developper = (q: string) => q
    .replace(/\$__timeFilter\(([\w.]+)\)/g, (_, c) => `${c} BETWEEN '${new Date(debut).toISOString()}' AND '${new Date(fin).toISOString()}'`)
    .replace(/\$\{noeud:sqlstring\}/g, choisis.map(n => `'${n}'`).join(",") || "''");
  const panneaux = PROJET.grafana.panneaux;
  const sqlDe = (debutTitre: string) => panneaux.find(p => p.titre.startsWith(debutTitre))?.sql ?? "";
  const serie = (f: (m: LigneMesure) => number | null, nom: (m: LigneMesure) => string) => {
    const s: Record<string, [number, number][]> = {};
    for (const m of mes) { const v = f(m); if (v !== null && !isNaN(v)) (s[nom(m)] ??= []).push([Date.parse(m.horodatage), v]); }
    return s;
  };
  const etats = b.etatNoeuds(sim.temps).filter(e => choisis.includes(e.nom));
  return (
    <div className="grafana pile">
      <div className="ligne grafana-barre">
        <strong>{PROJET.grafana.titre}</strong>
        <label className="ligne"><span className="doux">Nœud</span>
          <select value={noeud} onChange={e => setNoeud(e.target.value)}><option value="">Tout</option>{noms.map(n => <option key={n}>{n}</option>)}</select></label>
        <select value={periode} onChange={e => setPeriode(e.target.value)} aria-label="Période">{PERIODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        <span className="faible">Rafraîchissement : {PROJET.grafana.rafraichissement}</span>
      </div>
      <Panneau titre="État des nœuds" sql={sqlDe("État des nœuds")} developper={developper}>
        <table className="tableau"><thead><tr><th>Nœud</th><th>État</th><th>Dernière mesure</th><th>Batterie (V)</th><th>RSSI (dBm)</th><th>SNR (dB)</th><th>Mesures sur 24 h</th></tr></thead>
          <tbody>{etats.length === 0 ? <tr><td colSpan={7} className="vide">Aucune donnée</td></tr> : etats.map(e => (
            <tr key={e.dev_eui}><td>{e.nom}</td><td><Etat genre={e.etat === "en service" ? "ok" : e.etat === "batterie faible" ? "attention" : "erreur"}>{e.etat}</Etat></td>
              <td className="num">{e.derniere_mesure ? heureYaounde(e.derniere_mesure) : "–"}</td><td className="num">{e.batterie_v?.toFixed(2) ?? "–"}</td>
              <td className="num">{e.rssi ?? "–"}</td><td className="num">{e.snr ?? "–"}</td><td className="num">{e.mesures_24h}</td></tr>))}</tbody></table>
      </Panneau>
      <div className="grafana-grille">
        <Panneau titre="Particules par catégorie de taille (par m³)" sql={sqlDe("Particules")} developper={developper}>
          <Courbes series={(() => { const s: Record<string, [number, number][]> = {}; for (const m of mes) for (const [c, v] of Object.entries(b.categories(m))) (s[c.replace(/^\d\.\s*/, "")] ??= []).push([Date.parse(m.horodatage), v]); return s; })()} log />
        </Panneau>
        <Panneau titre="Température (°C) et humidité (%)" sql={sqlDe("Température")} developper={developper}>
          <Courbes series={{ ...serie(m => m.temperature, m => nomDe(m.dev_eui) + " · température"), ...serie(m => m.humidite, m => nomDe(m.dev_eui) + " · humidité") }} />
        </Panneau>
        <Panneau titre="Vent (m/s) et pluie (0 à 100)" sql={sqlDe("Vent")} developper={developper}>
          <Courbes series={{ ...serie(m => m.vent_ms, m => nomDe(m.dev_eui) + " · vent"), ...serie(m => m.pluie, m => nomDe(m.dev_eui) + " · pluie") }} />
        </Panneau>
        <Panneau titre="Batterie (V) et réception radio (RSSI, dBm)" sql={sqlDe("Batterie")} developper={developper}>
          <Courbes series={serie(m => m.batterie_v, m => nomDe(m.dev_eui) + " · batterie")} />
        </Panneau>
      </div>
      <Panneau titre="Anomalies" sql={sqlDe("Anomalies")} developper={developper}>
        <table className="tableau"><thead><tr><th>Quand</th><th>Nœud</th><th>Type</th><th>Détail</th></tr></thead>
          <tbody>{(() => { const a = b.anomalies.filter(x => Date.parse(x.horodatage) >= debut).slice(-30).reverse();
            return a.length === 0 ? <tr><td colSpan={4} className="vide">Aucune donnée</td></tr> : a.map(x => <tr key={x.id}><td className="num">{heureYaounde(x.horodatage)}</td><td>{x.dev_eui ? nomDe(x.dev_eui) : "–"}</td><td>{x.type}</td><td>{x.detail}</td></tr>); })()}</tbody></table>
      </Panneau>
      <p className="faible">{panneaux.filter(p => V2(p.sql)).length} panneaux de la version 2 (estimation du pollen par type) ne sont pas affichés : {panneaux.filter(p => V2(p.sql)).map(p => `« ${p.titre} »`).join(", ")}.</p>
    </div>
  );
}

function Panneau({ titre, sql, developper, children }: { titre: string; sql: string; developper: (q: string) => string; children: React.ReactNode }) {
  const [voir, setVoir] = useState(false);
  return (
    <section className="grafana-panneau">
      <header className="ligne entre"><strong>{titre}</strong>
        <button className={"btn petit discret" + (voir ? " actif" : "")} onClick={() => setVoir(!voir)} aria-expanded={voir} title="Inspecter la requête"><Code size={14} />Requête</button></header>
      {voir && (
        <div className="pile">
          <span className="faible">Requête écrite dans le tableau de bord :</span>
          <pre className="console">{sql}</pre>
          <span className="faible">Requête envoyée à PostgreSQL (macros remplacées) :</span>
          <pre className="console">{developper(sql)}</pre>
        </div>)}
      {children}
    </section>
  );
}

export function Courbes({ series, log }: { series: Record<string, [number, number][]>; log?: boolean }) {
  const noms = Object.keys(series).filter(k => series[k].length > 1).sort();
  if (!noms.length) return <p className="vide">Aucune donnée sur la période.</p>;
  const W = 560, H = 170, g = 52, d = 8, h = 10, b = 20;
  const pts = noms.flatMap(n => series[n]);
  const t0 = Math.min(...pts.map(p => p[0])), t1 = Math.max(...pts.map(p => p[0]));
  const f = (v: number) => (log ? Math.log10(Math.max(v, 0) + 1) : v);
  const vmin = log ? 0 : Math.min(...pts.map(p => p[1])), vmax = Math.max(...pts.map(p => f(p[1])));
  const X = (t: number) => g + ((t - t0) / Math.max(t1 - t0, 1)) * (W - g - d);
  const Y = (v: number) => H - b - ((f(v) - f(vmin)) / Math.max(vmax - f(vmin), 1e-9)) * (H - b - h);
  const etiquette = (v: number) => (log ? (10 ** v >= 1e6 ? `${(10 ** v / 1e6).toFixed(0)} M` : 10 ** v >= 1e3 ? `${(10 ** v / 1e3).toFixed(0)} k` : (10 ** v).toFixed(0)) : v.toLocaleString("fr-FR", { maximumFractionDigits: 1 }));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="courbe" role="img">
        <line x1={g} x2={W - d} y1={H - b} y2={H - b} className="axe" />
        <text x={g - 6} y={h + 4} textAnchor="end">{etiquette(log ? vmax : vmax)}</text>
        <text x={g - 6} y={H - b + 4} textAnchor="end">{etiquette(log ? 0 : vmin)}</text>
        <text x={g} y={H - 4}>{heureYaounde(t0, false)}</text>
        <text x={W - d} y={H - 4} textAnchor="end">{heureYaounde(t1, false)}</text>
        {noms.map((n, i) => <polyline key={n} className={"serie-" + (i % 6)} points={series[n].sort((a, c) => a[0] - c[0]).map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")} />)}
      </svg>
      <div className="legende">{noms.map((n, i) => <span key={n} className={"legende-" + (i % 6)}>{n}</span>)}</div>
    </div>
  );
}

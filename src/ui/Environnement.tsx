// Météo de la simulation : cycle automatique, ou conditions réglées à la main.
import { CloudRain, CloudSun, X } from "lucide-react";
import { useState } from "react";
import type { Environnement as Env } from "../simulation/types";
import { useSim } from "./contexte";

const SITUATIONS: [string, string, Omit<Env, "mode">][] = [
  ["Matinée sèche, pollen abondant", "Le cas étudié : beaucoup de grosses particules.", { temperature: 27, humidite: 55, vent: 2.5, pluie: false, pollen: 80, poussiere: 10 }],
  ["Averse", "La pluie lave l'air : pollen et poussière chutent.", { temperature: 22, humidite: 97, vent: 3.5, pluie: true, pollen: 60, poussiere: 10 }],
  ["Harmattan, air poussiéreux", "Beaucoup de fines particules sans pollen : le piège du compteur optique.", { temperature: 31, humidite: 30, vent: 4, pluie: false, pollen: 5, poussiere: 40 }],
  ["Nuit humide", "Humidité élevée : les gouttelettes faussent le comptage (risque R7).", { temperature: 21, humidite: 96, vent: 0.6, pluie: false, pollen: 2, poussiere: 8 }],
];

export function BoutonMeteo() {
  const sim = useSim();
  const [ouvert, setOuvert] = useState(false);
  const a = sim.air();
  const manuel = sim.montage.environnement?.mode === "manuel";
  return (
    <div className="meteo">
      <button className={"btn" + (manuel ? " actif" : "")} onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} title="Conditions de l'air">
        {a.pluie ? <CloudRain size={16} /> : <CloudSun size={16} />}
        <span className="num etiquette">{a.temperature.toFixed(0)} °C · {a.humidite.toFixed(0)} %{a.pluie ? " · pluie" : ""}</span>
      </button>
      {ouvert && <PanneauMeteo fermer={() => setOuvert(false)} />}
    </div>
  );
}

function PanneauMeteo({ fermer }: { fermer: () => void }) {
  const sim = useSim();
  const a = sim.air();
  const e: Env = sim.montage.environnement ?? { mode: "auto", temperature: Math.round(a.temperature), humidite: Math.round(a.humidite), vent: Math.round(a.vent * 10) / 10, pluie: a.pluie, pollen: Math.round(a.pollen), poussiere: Math.round(a.poussiere) };
  const fixer = (x: Partial<Env>) => { sim.montage.environnement = { ...e, ...x }; sim.modifie(); };
  const curseur = (cle: keyof Env, nom: string, min: number, max: number, pas: number, unite: string) => (
    <label className="champ">
      <span className="ligne entre"><span>{nom}</span><span className="num">{String(e[cle])} {unite}</span></span>
      <input type="range" min={min} max={max} step={pas} value={Number(e[cle])} disabled={e.mode !== "manuel"}
        onChange={ev => fixer({ [cle]: Number(ev.target.value) } as Partial<Env>)} />
    </label>);
  return (
    <div className="bulle-meteo" role="dialog" aria-label="Conditions de l'air">
      <div className="ligne entre"><strong>Conditions de l'air</strong>
        <button className="btn discret btn-icone petit" onClick={fermer} aria-label="Fermer"><X size={15} /></button></div>
      <div className="ligne">
        <button className={"btn petit" + (e.mode === "auto" ? " actif" : "")} onClick={() => fixer({ mode: "auto" })}>Automatique</button>
        <button className={"btn petit" + (e.mode === "manuel" ? " actif" : "")} onClick={() => fixer({ mode: "manuel" })}>Réglé à la main</button>
      </div>
      <p className="faible">{e.mode === "auto" ? "Cycle d'une journée à Yaoundé : chaleur l'après-midi, pollen le matin, averses certains jours." : "Les capteurs mesurent ces valeurs (avec un léger bruit). La pluie lave l'air."}</p>
      {e.mode === "manuel" && (
        <>
          <div className="situations">{SITUATIONS.map(([n, d, v]) =>
            <button key={n} className="btn petit" title={d} onClick={() => fixer({ ...v, mode: "manuel" })}>{n}</button>)}</div>
          {curseur("temperature", "Température", -5, 45, 0.5, "°C")}
          {curseur("humidite", "Humidité", 0, 100, 1, "%")}
          {curseur("vent", "Vent", 0, 20, 0.1, "m/s")}
          {curseur("pollen", "Pollen", 0, 200, 1, "grains/m³")}
          {curseur("poussiere", "Poussière (10 = ordinaire)", 0, 60, 1, "")}
          <label className="case"><input type="checkbox" checked={e.pluie} onChange={ev => fixer({ pluie: ev.target.checked })} />Il pleut</label>
        </>)}
      <div className="bloc meteo-actuel">
        <span className="doux">Mesuré maintenant :</span>
        <span className="num">{a.temperature.toFixed(1)} °C · {a.humidite.toFixed(0)} % · vent {a.vent.toFixed(1)} m/s · {a.pluie ? "pluie" : "sec"} · pollen {a.pollen.toFixed(0)} grains/m³</span>
      </div>
    </div>
  );
}

// Barre du haut : scénarios, fichiers, commandes de la simulation, thème.
import { CircleCheck, Download, FolderOpen, Menu, Moon, Pause, Play, StepForward, Sun, Target, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Simulateur } from "../simulation/moteur";
import type { Montage } from "../simulation/types";
import { useApp, useSim } from "./contexte";
import { LogoCagpoy } from "./Logo";
import { BoutonMeteo } from "./Environnement";

const VITESSES: [number, string][] = [[1, "× 1 (temps réel)"], [10, "× 10"], [60, "× 60 (1 min/s)"], [300, "× 300 (5 min/s)"]];

export function Barre({ ouvrirScenarios, reussi }: { ouvrirScenarios: () => void; reussi: boolean }) {
  const sim = useSim();
  const { theme, setTheme, scenario, remplacer, setTiroir } = useApp();
  const fichier = useRef<HTMLInputElement>(null);
  const [consigne, setConsigne] = useState(false);
  const d = new Date(sim.temps + 3600e3);
  const heure = d.toLocaleTimeString("fr-FR", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const jour = Math.floor((sim.temps - sim.montage.cree) / 864e5);

  const exporter = () => {
    const blob = new Blob([JSON.stringify({ format: "cagpoy-simulateur", version: 1, montage: sim.montage }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (sim.montage.nom || "montage").replace(/[^\w\- ]+/g, "") + ".cagpoy.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importer = async (f: File) => {
    try {
      const d = JSON.parse(await f.text());
      const m: Montage = d.montage ?? d;
      if (!Array.isArray(m.equipements) || !Array.isArray(m.cables)) throw new Error();
      remplacer(new Simulateur(m), null);
    } catch { alert("Ce fichier n'est pas un montage du simulateur CagPoY."); }
  };
  const basculer = (cle: "enPause" | "pasAPas") => { sim[cle] = !sim[cle]; sim.notifier(); };

  return (
    <header className="barre">
      <button className="btn btn-icone bouton-menu" onClick={() => setTiroir(true)} aria-label="Équipements" title="Équipements"><Menu size={18} /></button>
      <div className="marque">
        <LogoCagpoy />
        <span className="marque-sous">Simulateur</span>
        <span className="faible">{sim.montage.nom}</span>
        {scenario?.consigne && (
          <button className={"btn petit" + (reussi ? " reussi" : "")} onClick={() => setConsigne(!consigne)} aria-expanded={consigne}>
            {reussi ? <CircleCheck size={14} /> : <Target size={14} />}{reussi ? "Exercice réussi" : "Consigne"}
          </button>)}
        {consigne && scenario?.consigne && <div className="bulle-consigne" role="note"><strong>{scenario.titre}</strong><p>{scenario.consigne}</p></div>}
      </div>

      <div className="groupe">
        <button className="btn" onClick={ouvrirScenarios}><FolderOpen size={16} /><span className="etiquette">Scénarios</span></button>
        <button className="btn btn-icone" onClick={exporter} title="Exporter le montage dans un fichier" aria-label="Exporter le montage"><Download size={16} /></button>
        <button className="btn btn-icone" onClick={() => fichier.current?.click()} title="Importer un montage" aria-label="Importer un montage"><Upload size={16} /></button>
        <input ref={fichier} type="file" accept=".json" hidden onChange={e => e.target.files?.[0] && importer(e.target.files[0])} />
      </div>

      <BoutonMeteo />

      <div className="groupe simulation" role="group" aria-label="Simulation">
        <button className={"btn" + (sim.pasAPas ? "" : " principal")} disabled={sim.pasAPas} onClick={() => basculer("enPause")}>
          {sim.enPause ? <><Play size={16} /><span className="etiquette">Lecture</span></> : <><Pause size={16} /><span className="etiquette">Pause</span></>}
        </button>
        <button className={"btn" + (sim.pasAPas ? " actif" : "")} onClick={() => basculer("pasAPas")} aria-pressed={sim.pasAPas} title="Le temps n'avance qu'à chaque clic sur « Étape »"><span className="etiquette-courte">Pas à pas</span></button>
        <button className="btn" disabled={!sim.pasAPas} onClick={() => sim.etape()} title={sim.prochaineTache()?.nom}><StepForward size={16} /><span className="etiquette">Étape</span></button>
        <select value={sim.vitesse} onChange={e => { sim.vitesse = Number(e.target.value); sim.notifier(); }} aria-label="Vitesse de la simulation">
          {VITESSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <span className="horloge num" title="Heure de Yaoundé dans la simulation"><span className="horloge-jour">Jour {Math.max(1, jour + 1)} · </span>{heure}</span>
      </div>

      <button className="btn btn-icone" onClick={() => setTheme(theme === "clair" ? "sombre" : "clair")} title={theme === "clair" ? "Thème sombre" : "Thème clair"} aria-label="Changer de thème">
        {theme === "clair" ? <Moon size={16} /> : <Sun size={16} />}
      </button>
    </header>
  );
}

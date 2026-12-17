// Fenêtre des scénarios et des exercices.
import { CircleCheck, Target, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Simulateur } from "../simulation/moteur";
import { SCENARIOS, type Scenario } from "../simulation/scenarios";
import { stockage } from "../stockage/idb";
import { useApp } from "./contexte";

export function Scenarios({ fermer, fermable }: { fermer: () => void; fermable: boolean }) {
  const { remplacer } = useApp();
  const [reussis, setReussis] = useState<Record<string, number>>({});
  useEffect(() => { stockage.reussis().then(setReussis).catch(() => {}); }, []);
  const ouvrir = (sc: Scenario) => {
    const s = new Simulateur(sc.creer());
    sc.apres?.(s);
    remplacer(s, sc);
    fermer();
  };
  const Carte = ({ sc }: { sc: Scenario }) => (
    <button className="carte-scenario" onClick={() => ouvrir(sc)}>
      <div className="ligne entre"><strong>{sc.titre}</strong>
        {reussis[sc.id] && <span className="etat ok"><CircleCheck size={13} aria-hidden="true" />Réussi le {new Date(reussis[sc.id]).toLocaleDateString("fr-FR")}</span>}</div>
      <span className="doux">{sc.resume}</span>
    </button>);
  return (
    <div className="voile" role="dialog" aria-modal="true" aria-labelledby="titre-scenarios">
      <div className="fenetre">
        <header><h2 id="titre-scenarios">Scénarios</h2>
          {fermable && <button className="btn discret btn-icone" onClick={fermer} aria-label="Fermer"><X size={18} /></button>}</header>
        <div className="corps pile">
          <h3 className="section-titre">Pour commencer</h3>
          <div className="cartes">{SCENARIOS.filter(s => s.categorie === "depart").map(sc => <Carte key={sc.id} sc={sc} />)}</div>
          <h3 className="section-titre"><Target size={14} aria-hidden="true" /> Exercices de dépannage</h3>
          <div className="cartes">{SCENARIOS.filter(s => s.categorie === "exercice").map(sc => <Carte key={sc.id} sc={sc} />)}</div>
        </div>
      </div>
    </div>
  );
}

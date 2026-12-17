// Terminal : une console par machine (serveur, poste de programmation, poste utilisateur).
import { useEffect, useRef, useState } from "react";
import { executer, invite, suite, type Attente } from "../simulation/terminal";
import { useSim } from "./contexte";

interface Session { lignes: string[]; attente?: Attente; historique: string[] }

export function Terminal() {
  const sim = useSim();
  const machines = sim.montage.equipements.filter(e => ["serveur", "pcprog", "poste"].includes(e.type));
  const [id, setId] = useState<string | undefined>(machines[0]?.id);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const [saisie, setSaisie] = useState("");
  const [pos, setPos] = useState(-1);
  const zone = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const actif = machines.find(m => m.id === id) ?? machines[0];
  const ses: Session = (actif && sessions[actif.id]) || { lignes: ["Taper « aide » pour la liste des commandes."], historique: [] };

  // Ce que la commande attendait est-il arrivé ? (relu à chaque pas de simulation)
  useEffect(() => {
    if (!actif || !ses.attente) return;
    const r = suite(sim, actif.id, ses.attente);
    if (r.lignes.length || r.fini)
      setSessions(x => ({ ...x, [actif.id]: { ...ses, lignes: [...ses.lignes, ...r.lignes], attente: r.fini ? undefined : r.attente } }));
  });
  useEffect(() => { zone.current?.scrollTo({ top: zone.current.scrollHeight }); }, [ses.lignes.length]);

  if (!actif) return <p className="vide">Aucune machine avec un terminal : poser un serveur, un poste de programmation ou un poste utilisateur.</p>;

  const lancer = () => {
    const ligne = saisie;
    const r = executer(sim, actif.id, ligne);
    const base = r.effacer ? [] : [...ses.lignes, invite(actif) + " " + ligne, ...r.lignes];
    setSessions(x => ({ ...x, [actif.id]: { lignes: base.slice(-500), attente: r.attente, historique: ligne.trim() ? [...ses.historique, ligne] : ses.historique } }));
    setSaisie(""); setPos(-1);
  };
  const touche = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { if (!ses.attente) lancer(); }
    else if (e.key === "c" && e.ctrlKey && ses.attente) { e.preventDefault(); setSessions(x => ({ ...x, [actif.id]: { ...ses, lignes: [...ses.lignes, "^C"], attente: undefined } })); }
    else if (e.key === "ArrowUp" && ses.historique.length) { e.preventDefault(); const p = pos < 0 ? ses.historique.length - 1 : Math.max(0, pos - 1); setPos(p); setSaisie(ses.historique[p]); }
    else if (e.key === "ArrowDown" && pos >= 0) { e.preventDefault(); const p = pos + 1; if (p >= ses.historique.length) { setPos(-1); setSaisie(""); } else { setPos(p); setSaisie(ses.historique[p]); } }
  };
  return (
    <div className="terminal-zone">
      <div className="ligne entre">
        <select value={actif.id} onChange={e => setId(e.target.value)} aria-label="Machine">
          {machines.map(m => <option key={m.id} value={m.id}>{m.nom}</option>)}
        </select>
        <span className="faible">Flèches haut et bas : historique · Ctrl+C : arrêter l'attente</span>
      </div>
      <div className="terminal" ref={zone} onClick={() => champ.current?.focus()} role="log" aria-live="polite">
        {ses.lignes.map((l, i) => <div key={i}>{l || " "}</div>)}
        <div className="terminal-saisie">
          <span>{ses.attente ? "" : invite(actif)}</span>
          <input ref={champ} value={saisie} onChange={e => setSaisie(e.target.value)} onKeyDown={touche} spellCheck={false}
            aria-label="Commande" readOnly={!!ses.attente} placeholder={ses.attente ? "en attente… (Ctrl+C pour arrêter)" : ""} />
        </div>
      </div>
    </div>
  );
}

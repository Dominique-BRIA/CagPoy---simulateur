// Dock du bas : événements, moniteur série, vérification, tests, assistant.
import { Activity, BookOpen, Cable, CircleCheck, CircleHelp, CircleX, Circle, Eye, FlaskConical, ListChecks, Play, Send, SquareTerminal, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chaine, chercher, contexte, demanderEnLigne, prochainPas } from "../simulation/aide";
import { verifier, type Resultat } from "../simulation/regles";
import { testsIntegration, testsLogiciels, testsMateriel, type ResultatTest } from "../simulation/tests";
import { Etat } from "./champs";
import { useApp, useSim, type OngletDock } from "./contexte";
import { heureYaounde } from "./heure";
import { MoniteurSerie } from "./Serie";
import { Terminal } from "./Terminal";

export function Dock() {
  const sim = useSim();
  const { dock, setDock } = useApp();
  const regles = verifier(sim);
  const erreurs = regles.filter(r => r.statut === "erreur").length;
  const onglets: [OngletDock, string, typeof Activity, number?][] = [
    ["evenements", "Événements", Activity], ["serie", "Moniteur série", Cable], ["terminal", "Terminal", SquareTerminal], ["verification", "Vérification", ListChecks, erreurs],
    ["tests", "Tests", FlaskConical], ["assistant", "Assistant", CircleHelp]];
  return (
    <section className="dock" aria-label="Outils">
      <div className="onglets" role="tablist">
        {onglets.map(([id, nom, I, n]) => (
          <button key={id} role="tab" className="onglet" aria-selected={dock === id} onClick={() => setDock(id)}>
            <I size={15} aria-hidden="true" />{nom}{n ? <span className="compteur erreur" aria-label={`${n} erreurs`}>{n}</span> : null}
          </button>))}
      </div>
      <div className="dock-corps">
        {dock === "evenements" && <Evenements />}
        {dock === "serie" && <SerieDock />}
        {dock === "terminal" && <Terminal />}
        {dock === "verification" && <Verification regles={regles} />}
        {dock === "tests" && <Tests />}
        {dock === "assistant" && <Assistant />}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ événements */
const FILTRES = ["Tous", "LoRa", "UDP", "ChirpStack", "MQTT", "SQL", "Électrique", "Échecs seulement"];

function Evenements() {
  const sim = useSim();
  const { evenement, setEvenement } = useApp();
  const [filtre, setFiltre] = useState("Tous");
  const liste = sim.journal.filter(e => filtre === "Tous" || (filtre === "Échecs seulement" ? e.statut === "echec" : filtre === "UDP" ? ["UDP", "WebSocket"].includes(e.protocole) : e.protocole === filtre)).slice().reverse();
  const choisi = sim.journal.find(e => e.id === evenement);
  return (
    <div className="evenements">
      <div className="liste-evenements">
        <div className="ligne entre barre-filtre">
          <select value={filtre} onChange={e => setFiltre(e.target.value)} aria-label="Filtrer les événements">{FILTRES.map(f => <option key={f}>{f}</option>)}</select>
          <span className="faible">{liste.length} événement(s)</span>
        </div>
        {liste.length === 0 ? <p className="vide">Aucun événement. Lancer la simulation (bouton Lecture) ou avancer pas à pas.</p> : (
          <table className="tableau">
            <thead><tr><th>Heure</th><th>De</th><th>Vers</th><th>Protocole</th><th>Événement</th><th>État</th></tr></thead>
            <tbody>{liste.slice(0, 200).map(e => (
              <tr key={e.id} className={"cliquable" + (e.id === evenement ? " choisi" : "")} onClick={() => setEvenement(e.id)}>
                <td className="num">{heureYaounde(e.t)}</td><td>{e.de}</td><td>{e.vers}</td><td className="mono">{e.protocole}</td><td>{e.resume}</td>
                <td>{e.statut === "ok" ? <Etat genre="ok">Réussi</Etat> : e.statut === "echec" ? <Etat genre="erreur">Échec</Etat> : <Etat genre="neutre">Info</Etat>}</td></tr>))}
            </tbody>
          </table>)}
      </div>
      <div className="inspecteur">
        {!choisi ? <p className="vide">Choisir un événement pour voir son contenu, couche par couche.</p> : (
          <div className="pile">
            <strong>{choisi.resume}</strong>
            <span className="doux">{choisi.de} → {choisi.vers} · {heureYaounde(choisi.t)}</span>
            {choisi.raison && <div className="bandeau erreur"><TriangleAlert size={15} aria-hidden="true" /><span>{choisi.raison}</span></div>}
            {choisi.couches.map((c, i) => (
              <div key={i} className="couche">
                <div className="couche-nom">{c.nom}</div>
                <dl>{c.champs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}</dl>
              </div>))}
          </div>)}
      </div>
    </div>
  );
}

function SerieDock() {
  const sim = useSim();
  const cartes = sim.montage.equipements.filter(e => e.type === "heltec");
  const [id, setId] = useState(cartes[0]?.id);
  if (!cartes.length) return <p className="vide">Aucune carte Heltec dans le montage.</p>;
  const actif = cartes.some(c => c.id === id) ? id! : cartes[0].id;
  return (
    <div className="pile">
      {cartes.length > 1 && <select value={actif} onChange={e => setId(e.target.value)}>{cartes.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}</select>}
      <MoniteurSerie heltecId={actif} hauteur={150} />
    </div>
  );
}

/* --------------------------------------------------------- vérification */
function Verification({ regles }: { regles: Resultat[] }) {
  const { choisir } = useApp();
  const [tout, setTout] = useState(false);
  const n = (s: string) => regles.filter(r => r.statut === s).length;
  const phases = [...new Set(regles.map(r => r.phase))].sort((a, b) => parseInt(a) - parseInt(b));
  return (
    <div className="pile">
      <div className="ligne entre">
        <div className="ligne">
          <Etat genre={n("erreur") ? "erreur" : "neutre"}>{n("erreur")} erreur{n("erreur") > 1 ? "s" : ""}</Etat>
          <Etat genre={n("attention") ? "attention" : "neutre"}>{n("attention")} à surveiller</Etat>
          <Etat genre="ok">{n("ok")} règle{n("ok") > 1 ? "s" : ""} respectée{n("ok") > 1 ? "s" : ""}</Etat>
        </div>
        <label className="case"><input type="checkbox" checked={tout} onChange={e => setTout(e.target.checked)} />Afficher les règles respectées</label>
      </div>
      {phases.map(p => {
        const rs = regles.filter(r => r.phase === p && (tout || r.statut !== "ok"));
        if (!rs.length) return null;
        return (
          <div key={p}>
            <h4 className="section-titre">{p}</h4>
            {rs.map(r => (
              <div key={r.id} className="regle">
                {r.statut === "ok" ? <CircleCheck size={16} className="ic-ok" aria-label="Respectée" /> : r.statut === "erreur" ? <CircleX size={16} className="ic-erreur" aria-label="Erreur" /> : <TriangleAlert size={16} className="ic-attention" aria-label="À surveiller" />}
                <div className="regle-texte"><strong>{r.titre}</strong><span>{r.message}</span>{r.guide && <span className="faible"><BookOpen size={12} aria-hidden="true" /> Guide de montage, section {r.guide}</span>}</div>
                {r.eq && r.statut !== "ok" && <button className="btn petit" onClick={() => choisir(r.eq!, r.onglet)}><Eye size={14} />Montrer</button>}
              </div>))}
          </div>);
      })}
      {n("erreur") + n("attention") === 0 && !tout && <p className="vide">Toutes les règles du guide sont respectées.</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- tests */
function Tests() {
  const sim = useSim();
  const cartes = sim.montage.equipements.filter(e => e.type === "heltec");
  const [materiel, setMateriel] = useState<ResultatTest[] | null>(null);
  const [logiciel, setLogiciel] = useState<ResultatTest[] | null>(null);
  const [integration, setIntegration] = useState<string[] | null>(null);
  const Liste = ({ r }: { r: ResultatTest[] }) => (
    <table className="tableau"><tbody>{r.map(x => (
      <tr key={x.id}><td className="mono">{x.id}</td><td>{x.titre}</td><td>{x.ok ? <Etat genre="ok">Réussi</Etat> : <Etat genre="erreur">Échoué</Etat>}</td>
        <td>{x.detail}{x.aFaire && <div className="faible">{x.aFaire}</div>}</td></tr>))}</tbody></table>);
  return (
    <div className="tests">
      <div className="bloc pile">
        <div className="ligne entre"><strong>Tests unitaires du matériel</strong>
          <button className="btn petit" disabled={!cartes.length} onClick={() => setMateriel(testsMateriel(sim, cartes[0].id))}><Play size={14} />Lancer</button></div>
        <span className="faible">Multimètre et mode diagnostic du nœud (guide 11.2).</span>
        {materiel && <Liste r={materiel} />}
      </div>
      <div className="bloc pile">
        <div className="ligne entre"><strong>Tests unitaires du logiciel</strong>
          <button className="btn petit" onClick={() => setLogiciel(testsLogiciels())}><Play size={14} />Lancer</button></div>
        <span className="faible">Le décodeur et les blocs Node-RED du projet, testés seuls (guide 11.3).</span>
        {logiciel && <><Etat genre={logiciel.every(x => x.ok) ? "ok" : "erreur"}>{logiciel.filter(x => x.ok).length} sur {logiciel.length}</Etat><Liste r={logiciel} /></>}
      </div>
      <div className="bloc pile">
        <div className="ligne entre"><strong>Tests d'intégration</strong>
          <button className="btn petit" onClick={() => setIntegration(testsIntegration(sim).lignes)}><Play size={14} />Lancer</button></div>
        <span className="faible">Une trame d'essai suit la chaîne Mosquitto → Node-RED → base → pages, puis est effacée (guide 11.4).</span>
        {integration && <div className="console">{integration.join("\n")}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- assistant */
interface Echange { id: number; q: string; enLigne: string | null; raison?: string; fiches: ReturnType<typeof chercher>; attente: boolean }

function Assistant() {
  const sim = useSim();
  const { choisir } = useApp();
  const maillons = chaine(sim);
  const pas = prochainPas(sim);
  const [question, setQuestion] = useState("");
  const [fil, setFil] = useState<Echange[]>([]);
  const bas = useRef<HTMLDivElement>(null);
  // Le fil descend tout seul jusqu'au dernier message, comme une messagerie.
  useEffect(() => { bas.current?.scrollIntoView({ block: "end" }); }, [fil]);
  const demander = async () => {
    const q = question.trim();
    if (!q) return;
    const id = Date.now();
    setQuestion("");
    setFil(f => [...f, { id, q, enLigne: null, fiches: chercher(q), attente: true }]);
    const r = await demanderEnLigne(q, contexte(sim));
    setFil(f => f.map(x => x.id === id ? { ...x, enLigne: r.reponse ?? null, raison: r.erreur, attente: false } : x));
  };
  return (
    <div className="assistant">
      <div className="pile">
        <strong>Chaîne du nœud</strong>
        <ol className="chaine">{maillons.map((m, i) => (
          <li key={i} className={m.etat}>
            {m.etat === "ok" ? <CircleCheck size={15} aria-label="Fonctionne" /> : m.etat === "echec" ? <CircleX size={15} aria-label="En panne" /> : <Circle size={15} aria-label="Pas encore vérifié" />}
            <div><span>{m.nom}</span><small>{m.detail}</small></div>
          </li>))}</ol>
      <div className="bloc pile prochain-pas">
        <strong>{pas.titre}</strong><span>{pas.texte}</span>
        <div className="ligne">
          {pas.eq && <button className="btn petit" onClick={() => choisir(pas.eq!, pas.onglet)}><Eye size={14} />Montrer</button>}
          {pas.guide && <span className="faible"><BookOpen size={12} aria-hidden="true" /> Guide, section {pas.guide}</span>}
        </div>
      </div>
      </div>
      <div className="conversation">
        <div className="fil" role="log" aria-live="polite" aria-label="Conversation avec l'assistant">
          {fil.length === 0 && <p className="vide">Posez une question sur votre montage. L'assistant répond à partir du diagnostic du simulateur.</p>}
          {fil.map(x => (
            <div key={x.id} className="echange">
              <div className="message moi">{x.q}</div>
              {x.attente ? <div className="message lui faible">L'assistant réfléchit…</div>
                : x.enLigne ? <div className="message lui">{x.enLigne}</div>
                : <div className="message lui pile">
                    <span className="faible">Assistant en ligne indisponible{x.raison ? ` (${x.raison})` : ""} : voici l'aide intégrée.</span>
                    {x.fiches.length ? x.fiches.map(f => <div key={f.titre} className="pile"><strong>{f.titre}</strong><span>{f.texte}</span>{f.guide && <span className="faible">Guide, section {f.guide}</span>}</div>)
                      : <span>Aucune fiche ne correspond. Suivre le prochain pas, à gauche, ou lancer la vérification.</span>}
                  </div>}
            </div>))}
          <div ref={bas} />
        </div>
        <form className="saisie-question" onSubmit={e => { e.preventDefault(); demander(); }}>
          <input type="text" value={question} onChange={e => setQuestion(e.target.value)}
            placeholder="Votre question : « pourquoi mon nœud ne rejoint pas le réseau ? »" aria-label="Question à l'assistant" />
          <button className="btn principal" type="submit" disabled={!question.trim()}><Send size={15} />Envoyer</button>
        </form>
      </div>
    </div>
  );
}

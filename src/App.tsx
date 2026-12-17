// Application : barre, palette, plan, panneau, dock ; boucle de simulation ; sauvegarde automatique.
import { useEffect, useMemo, useRef, useState } from "react";
import { Simulateur } from "./simulation/moteur";
import { SCENARIOS, type Scenario } from "./simulation/scenarios";
import { stockage, type SauvegardeMontage } from "./stockage/idb";
import { Barre } from "./ui/Barre";
import { Contexte, useLocal, useMedia, type EtatApp, type OngletDock } from "./ui/contexte";
import { Dock } from "./ui/Dock";
import { Palette } from "./ui/Palette";
import { Panneau } from "./ui/Panneau";
import { Plan } from "./ui/Plan";
import { Poignee } from "./ui/Poignee";
import { Scenarios } from "./ui/Scenarios";

const vide = SCENARIOS.find(s => s.id === "vide")!;

export default function App() {
  const [sim, setSim] = useState(() => new Simulateur(vide.creer()));
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<string | null>(null);
  const [dock, setDock] = useState<OngletDock>("evenements");
  const [evenement, setEvenement] = useState<number | null>(null);
  const [theme, setTheme] = useLocal<"clair" | "sombre">("cagpoy-theme",
    window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "sombre" : "clair");
  const [scenarios, setScenarios] = useState(false);
  const [pret, setPret] = useState(false);
  const [reussi, setReussi] = useState(false);
  const [plein, setPlein] = useState(false);
  // Tailles des zones, réglables à la souris et mémorisées.
  const [lPalette, setLPalette] = useLocal("cagpoy-l-palette", 200);
  const [lPanneau, setLPanneau] = useLocal("cagpoy-l-panneau", 400);
  const [hDock, setHDock] = useLocal("cagpoy-h-dock", 300);
  const [replie, setReplie] = useLocal("cagpoy-palette-repliee", window.innerWidth < 1100);
  const [tiroir, setTiroir] = useState(false);
  const telephone = useMedia("(max-width: 760px)");
  // Tablette : le panneau de droite n'apparaît que lorsqu'un équipement est choisi, et reste étroit.
  const tablette = useMedia("(max-width: 1100px)");
  // Vrai dès que l'utilisateur a ouvert un montage : la sauvegarde lue ensuite ne doit pas l'écraser.
  const choixFait = useRef(false);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  // Reprise du dernier montage enregistré dans le navigateur.
  useEffect(() => {
    stockage.lireMontage("courant").then(s => {
      if (choixFait.current) return;
      if (s?.montage) {
        const nv = new Simulateur(s.montage);
        for (const id of s.pilesLancees ?? []) nv.lancerPile(id);
        setSim(nv);
        setScenario(SCENARIOS.find(x => x.id === s.scenario) ?? null);
      } else setScenarios(true);
    }).catch(() => setScenarios(true)).finally(() => setPret(true));
  }, []);

  // Horloge : 10 pas par seconde réelle.
  useEffect(() => {
    const t = setInterval(() => { if (!sim.enPause && !sim.pasAPas) sim.avancer(100 * sim.vitesse); }, 100);
    return () => clearInterval(t);
  }, [sim]);

  // Sauvegarde automatique (1,5 s après la dernière modification) et suivi de l'exercice.
  const minuterie = useRef<number | undefined>(undefined);
  useEffect(() => sim.abonner(() => {
    if (scenario?.reussi && !reussi && scenario.reussi(sim)) { setReussi(true); stockage.marquerReussi(scenario.id).catch(() => {}); }
    clearTimeout(minuterie.current);
    minuterie.current = window.setTimeout(() => {
      const s: SauvegardeMontage = { nom: sim.montage.nom, montage: sim.montage, scenario: scenario?.id, enregistre: Date.now(),
        pilesLancees: sim.montage.equipements.filter(e => e.type === "serveur" && sim.etatPile(e.id) === "lancee").map(e => e.id) };
      stockage.ecrireMontage("courant", s).catch(() => {});
    }, 1500);
  }), [sim, scenario, reussi]);

  const valeur: EtatApp = useMemo(() => ({
    sim, scenario, selection, onglet, dock, evenement, theme,
    remplacer: (s, sc) => { choixFait.current = true; setSim(s); setScenario(sc); setSelection(null); setEvenement(null); setReussi(false); },
    choisir: (id, o) => { setSelection(id); if (o) setOnglet(o); },
    setOnglet, setDock, setEvenement, setTheme, plein, setPlein, replie, setReplie, tiroir, setTiroir,
  }), [sim, scenario, selection, onglet, dock, evenement, theme, setTheme, plein, replie, setReplie, tiroir]);

  const lDroite = !tablette ? lPanneau : selection ? Math.min(lPanneau, 360) : 0;

  return (
    <Contexte.Provider value={valeur}>
      <div className={"app" + (plein ? " plein" : "") + (replie ? " palette-repliee" : "") + (tiroir ? " tiroir" : "") + (selection ? " avec-selection" : "") + (lDroite === 0 ? " sans-panneau" : "")}
        style={{ "--l-palette": (replie ? 56 : lPalette) + "px", "--l-panneau": lDroite + "px", "--h-dock": hDock + "px" } as React.CSSProperties}>
        <Barre ouvrirScenarios={() => setScenarios(true)} reussi={reussi} />
        <Palette />
        <main className="zone-plan"><Plan /></main>
        <Panneau />
        <Dock />
        {tiroir && <div className="voile-tiroir" onClick={() => setTiroir(false)} aria-hidden="true" />}
        {!plein && !telephone && <>
          {!replie && <Poignee sens="colonne" position={{ left: lPalette - 3 }} valeur={lPalette} defaut={200} min={140} max={360} changer={setLPalette} libelle="Largeur de la palette" />}
          {lDroite > 0 && <Poignee sens="colonne" position={{ right: lDroite - 3 }} valeur={lPanneau} defaut={400} min={300} max={760} changer={setLPanneau} inverse libelle="Largeur du panneau" />}
          <Poignee sens="ligne" position={{ left: replie ? 56 : lPalette, right: lDroite, bottom: hDock - 3 }} valeur={hDock} defaut={300} min={140} max={700} changer={setHDock} inverse libelle="Hauteur des outils" />
        </>}
      </div>
      {pret && scenarios && <Scenarios fermer={() => setScenarios(false)} fermable={true} />}
    </Contexte.Provider>
  );
}

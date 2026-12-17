// Plan de travail : équipements, câbles, liaisons radio et Wi-Fi, paquets en mouvement.
import { CircleCheck, CircleX, Circle } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE } from "react";
import { creerEquipement, TYPES } from "../simulation/catalogue";
import type { EvenementReseau } from "../simulation/moteur";
import type { Equipement, TypeEquipement } from "../simulation/types";
import { useApp, useSim } from "./contexte";
import { IconeEquipement } from "./icones";

const L = 128, H = 78;                       // taille d'une tuile d'équipement
const NOMS_SERVEUR = ["ChirpStack", "Mosquitto", "Node-RED", "PostgreSQL"];

interface Anim { id: number; x1: number; y1: number; x2: number; y2: number; debut: number; proto: string; echec: boolean }

export function Plan() {
  const sim = useSim();
  const { selection, choisir } = useApp();
  const svg = useRef<SVGSVGElement>(null);
  const [glisse, setGlisse] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [anims, setAnims] = useState<Anim[]>([]);
  const vu = useRef(0);
  const m = sim.montage;
  // Cadre ajusté aux équipements : le plan reste lisible quelle que soit la taille de l'écran.
  const [recadrage, setRecadrage] = useState(0);
  const cadre = useMemo(() => {
    if (!m.equipements.length) return [0, 0, 1400, 760];
    const xs = m.equipements.map(e => e.x), ys = m.equipements.map(e => e.y);
    const x0 = Math.min(...xs) - 110, y0 = Math.min(...ys) - 80;
    return [x0, y0, Math.max(Math.max(...xs) - x0 + 110, 700), Math.max(Math.max(...ys) - y0 + 80, 420)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, m.equipements.length, recadrage]);

  const point = (cx: number, cy: number) => {
    const s = svg.current!, p = s.createSVGPoint();
    p.x = cx; p.y = cy;
    return p.matrixTransform(s.getScreenCTM()!.inverse());
  };

  // Nouveaux événements réseau -> paquets animés entre deux équipements.
  useEffect(() => {
    const nouveaux = sim.journal.filter(e => e.id > vu.current);
    if (!nouveaux.length) return;
    vu.current = sim.journal[sim.journal.length - 1].id;
    const placer = (nom: string): Equipement | undefined =>
      m.equipements.find(e => e.nom === nom) ?? (NOMS_SERVEUR.includes(nom) ? m.equipements.find(e => e.type === "serveur") : undefined);
    const a: Anim[] = [];
    for (const e of nouveaux.slice(-6) as EvenementReseau[]) {
      const de = placer(e.de), vers = placer(e.vers);
      if (!de || !vers || de.id === vers.id) continue;
      a.push({ id: e.id, x1: de.x, y1: de.y, x2: vers.x, y2: vers.y, debut: performance.now(), proto: e.protocole, echec: e.statut === "echec" });
    }
    if (a.length) setAnims(x => [...x, ...a]);
  });
  useEffect(() => {
    if (!anims.length) return;
    let f = 0;
    const boucle = () => { setAnims(x => x.filter(a => performance.now() - a.debut < 1100)); f = requestAnimationFrame(boucle); };
    f = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(f);
  }, [anims.length > 0]);

  const bas = (e: PE, eq: Equipement) => {
    e.stopPropagation();
    try { (e.target as Element).setPointerCapture(e.pointerId); } catch { /* pointeur sans capture possible */ }
    const p = point(e.clientX, e.clientY);
    setGlisse({ id: eq.id, dx: p.x - eq.x, dy: p.y - eq.y });
    choisir(eq.id);
  };
  const deplacer = (e: PE) => {
    if (!glisse) return;
    const p = point(e.clientX, e.clientY);
    const eq = sim.eq(glisse.id);
    if (eq) { eq.x = Math.round(p.x - glisse.dx); eq.y = Math.round(p.y - glisse.dy); sim.notifier(); }
  };
  const lacher = () => { if (glisse) { setGlisse(null); setRecadrage(r => r + 1); sim.modifie(); } };

  const deposer = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData("text/cagpoy-type") as TypeEquipement;
    if (!type || !TYPES[type]) return;
    e.preventDefault();
    const p = point(e.clientX, e.clientY);
    const eq = creerEquipement(type, Math.round(p.x), Math.round(p.y));
    m.equipements.push(eq);
    sim.modifie();
    choisir(eq.id);
  };

  // Câbles regroupés par paire d'équipements.
  const paires = new Map<string, { a: Equipement; b: Equipement; n: number }>();
  for (const c of m.cables) {
    const a = sim.eq(c.a.eq), b = sim.eq(c.b.eq);
    if (!a || !b || a.id === b.id) continue;
    const k = [a.id, b.id].sort().join("|");
    const p = paires.get(k) ?? paires.set(k, { a, b, n: 0 }).get(k)!;
    p.n++;
  }
  const routeur = m.equipements.find(e => e.type === "routeur");
  const sansFil = routeur ? m.equipements.filter(e => ["passerelle", "serveur", "poste"].includes(e.type) && sim.ipDe(e.id).connecte) : [];
  const radios = m.equipements.filter(e => e.type === "heltec").flatMap(h => m.equipements.filter(e => e.type === "passerelle").map(p => ({ h, p })));

  return (
    <svg ref={svg} className="plan" viewBox={cadre.join(" ")} role="application" aria-label="Plan de travail"
      onPointerMove={deplacer} onPointerUp={lacher} onPointerDown={() => choisir(null)}
      onDragOver={e => e.preventDefault()} onDrop={deposer}>
      <defs>
        <pattern id="quadrillage" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" className="plan-point" /></pattern>
      </defs>
      <rect x={cadre[0] - 2000} y={cadre[1] - 2000} width={cadre[2] + 4000} height={cadre[3] + 4000} fill="url(#quadrillage)" />

      {radios.map(({ h, p }) => (
        <g key={h.id + p.id} className="liaison-radio">
          <line x1={h.x} y1={h.y} x2={p.x} y2={p.y} />
          <text x={(h.x + p.x) / 2} y={(h.y + p.y) / 2 - 8} textAnchor="middle">radio LoRa · {Math.round(Math.hypot(h.x - p.x, h.y - p.y) * m.echelle)} m</text>
        </g>
      ))}
      {routeur && sansFil.map(e => <line key={"w" + e.id} className="liaison-wifi" x1={e.x} y1={e.y} x2={routeur.x} y2={routeur.y} />)}
      {[...paires.values()].map(({ a, b, n }) => {
        const actif = selection === a.id || selection === b.id;
        return (
          <g key={a.id + b.id} className={"cable" + (actif ? " actif" : "")}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            {n > 1 && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 5} textAnchor="middle">{n} fils</text>}
          </g>
        );
      })}

      {m.equipements.map(eq => <Tuile key={eq.id} eq={eq} choisi={selection === eq.id} onBas={e => bas(e, eq)} />)}

      {anims.map(a => {
        const t = Math.min(1, (performance.now() - a.debut) / 900);
        const x = a.x1 + (a.x2 - a.x1) * t, y = a.y1 + (a.y2 - a.y1) * t;
        return (
          <g key={a.id} transform={`translate(${x},${y})`} className={"paquet" + (a.echec ? " echec" : "")} aria-hidden="true">
            <rect x={-26} y={-10} width={52} height={20} rx={5} />
            <text y={4} textAnchor="middle">{a.proto}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Tuile({ eq, choisi, onBas }: { eq: Equipement; choisi: boolean; onBas: (e: PE) => void }) {
  const sim = useSim();
  const etat = etatCourt(sim, eq);
  return (
    <g transform={`translate(${eq.x - L / 2},${eq.y - H / 2})`} className={"tuile" + (choisi ? " choisie" : "") + (eq.endommage ? " detruite" : "")}
      onPointerDown={onBas} role="button" aria-label={`${eq.nom} (${TYPES[eq.type].nom})`}>
      <title>{TYPES[eq.type].nom}{eq.endommage ? ` — détruit : ${eq.endommage}` : ""}</title>
      <rect width={L} height={H} rx={10} />
      <foreignObject x={0} y={8} width={L} height={26}><div className="tuile-icone"><IconeEquipement type={eq.type} taille={24} /></div></foreignObject>
      <text x={L / 2} y={50} textAnchor="middle" className="tuile-nom">{eq.nom.length > 17 ? eq.nom.slice(0, 16) + "…" : eq.nom}</text>
      {etat && (
        <foreignObject x={0} y={55} width={L} height={20}>
          <div className={"tuile-etat " + etat.genre}>
            {etat.genre === "ok" ? <CircleCheck size={11} /> : etat.genre === "erreur" ? <CircleX size={11} /> : <Circle size={11} />}
            <span>{etat.texte}</span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}

function etatCourt(sim: ReturnType<typeof useSim>, eq: Equipement): { genre: "ok" | "erreur" | "neutre"; texte: string } | null {
  if (eq.endommage) return { genre: "erreur", texte: "Détruit" };
  switch (eq.type) {
    case "heltec":
      if (!sim.elec.heltecAlimentee(eq.id)) return { genre: "neutre", texte: "Hors tension" };
      return eq.config.flash ? { genre: "ok", texte: eq.config.flash.config.MODE_DIAGNOSTIC ? "Diagnostic" : "En service" } : { genre: "neutre", texte: "Sans programme" };
    case "passerelle": {
      if (!eq.config.alimentee) return { genre: "neutre", texte: "Éteinte" };
      const vu = sim.derniereVuePasserelle(eq.cache.eui);
      return vu && sim.temps - vu < 90e3 ? { genre: "ok", texte: "En ligne" } : { genre: "erreur", texte: "Hors ligne" };
    }
    case "serveur": {
      const p = sim.etatPile(eq.id);
      return p === "lancee" ? { genre: "ok", texte: sim.ipDe(eq.id).ip ?? "Démarrée" } : p === "demarrage" ? { genre: "neutre", texte: "Démarrage…" } : { genre: "neutre", texte: "Pile arrêtée" };
    }
    case "poste": { const w = sim.ipDe(eq.id); return w.connecte ? { genre: "ok", texte: w.ip! } : { genre: "neutre", texte: "Hors réseau" }; }
    case "routeur": return { genre: "ok", texte: eq.config.ssid };
    default: return null;
  }
}

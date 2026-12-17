// Fonction Vercel : l'assistant du simulateur.
//
// La clé reste ici, côté serveur (réglages Vercel → Environment Variables) :
//   GEMINI_API_KEY   clé d'API (Google AI Studio)
//   GEMINI_MODELE    facultatif, nom du modèle (sinon : gemini-flash-latest, gemini-flash-lite-latest, puis les modèles « flash » proposés)
//
// L'assistant n'est jamais juge : le diagnostic vient du moteur du simulateur,
// envoyé dans `contexte`. Il ne fait que l'expliquer simplement.

const CONSIGNE = `Tu es l'assistant du simulateur CagPoY, un projet IoT d'étudiants : nœud Heltec + capteurs, radio LoRaWAN, passerelle, serveur avec ChirpStack, Mosquitto, Node-RED, PostgreSQL et Grafana.
Règles :
- Réponds en français simple, en 8 phrases au plus, sans jargon inutile.
- Appuie-toi UNIQUEMENT sur le diagnostic fourni (chaîne du nœud, règles non respectées, moniteur série). N'invente aucune panne ni aucune valeur.
- Dis quoi faire, dans l'ordre, et cite la section du guide de montage quand elle est donnée.
- Si le diagnostic ne permet pas de répondre, dis-le et propose de lancer le vérificateur ou les tests.
- Ne parle jamais de toi, de ton fournisseur ni du modèle utilisé.`;

// Limite simple par appareil (au mieux : la mémoire d'une instance n'est pas partagée).
const compteurs = new Map<string, { n: number; debut: number }>();
const LIMITE_HEURE = 20;

export async function POST(requete: Request): Promise<Response> {
  // Une espace ou des guillemets copiés avec la clé suffisent à la faire refuser.
  const cle = (process.env.GEMINI_API_KEY ?? "").trim().replace(/^["']|["']$/g, "");
  if (!cle) return Response.json({ erreur: "Assistant en ligne non configuré." }, { status: 503 });

  const qui = requete.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnu";
  const maintenant = Date.now();
  const c = compteurs.get(qui);
  if (!c || maintenant - c.debut > 3600e3) compteurs.set(qui, { n: 1, debut: maintenant });
  else if (++c.n > LIMITE_HEURE) return Response.json({ erreur: "Limite de questions atteinte pour cette heure." }, { status: 429 });

  let corps: { question?: unknown; contexte?: unknown };
  try { corps = await requete.json(); } catch { return Response.json({ erreur: "Requête illisible." }, { status: 400 }); }
  const question = String(corps.question ?? "").slice(0, 600).trim();
  const contexte = String(corps.contexte ?? "").slice(0, 6000);
  if (!question) return Response.json({ erreur: "Question vide." }, { status: 400 });

  // Le modèle demandé, puis les modèles « flash » que le service propose vraiment à cette clé.
  // L'alias gemini-flash-latest d'abord : c'est lui qui répond vite avec la clé du projet ; les modèles
  // datés (liste du service) restent en secours. gemini-2.5-flash, encore listé, est refusé (404).
  const offerts = await modelesDisponibles(cle);
  // Le quota gratuit est compté par modèle : l'alias léger prend le relais quand le premier est épuisé.
  const modeles = [...new Set([process.env.GEMINI_MODELE?.trim(), "gemini-flash-latest", "gemini-flash-lite-latest", ...offerts]
    .filter(Boolean) as string[])].slice(0, 4);
  // Réflexion courte : expliquer un diagnostic déjà établi ne demande pas de long raisonnement,
  // et les modèles récents réfléchissent longtemps par défaut.
  const corpsGemini = (modele: string, reflexion: boolean) => JSON.stringify({
    systemInstruction: { parts: [{ text: CONSIGNE }] },
    contents: [{ role: "user", parts: [{ text: `DIAGNOSTIC DU SIMULATEUR\n${contexte}\n\nQUESTION DE L'ÉTUDIANT\n${question}` }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 2048,
      ...(reflexion ? { thinkingConfig: /gemini-2\./.test(modele) ? { thinkingBudget: 0 } : { thinkingLevel: "low" } } : {}) },
  });
  const essais: string[] = [];
  const statuts = new Set<number>();
  let motifs = "";
  const debut = Date.now();
  for (const modele of modeles) {
    let reflexion = true;
    for (let tentative = 0; tentative < 2; tentative++) {
      if (Date.now() - debut > 30e3) break;                    // rester sous la durée permise à la fonction
      let r: Response;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modele)}:generateContent`, {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": cle }, body: corpsGemini(modele, reflexion),
          signal: AbortSignal.timeout(25e3) });
      } catch { essais.push(`${modele}:délai`); statuts.add(504); break; }
      if (r.ok) {
        const d = await r.json();
        const reponse = d?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("").trim();
        if (reponse) return Response.json({ reponse });
        essais.push(`${modele}:vide`); statuts.add(502); break;
      }
      const texte = await r.text();
      statuts.add(r.status);
      essais.push(`${modele}:${r.status}`);
      motifs += " " + (texte.match(/"status":\s*"([A-Z_]+)"/)?.[1] ?? "") + " " + (texte.match(/"reason":\s*"([A-Z_]+)"/)?.[1] ?? "");
      console.error("assistant", modele, r.status, texte.slice(0, 400));   // visible dans les journaux Vercel
      if (r.status === 503 && tentative === 0) { await new Promise(f => setTimeout(f, 1500)); continue; }   // surcharge souvent passagère
      if (r.status === 400 && /thinking/i.test(texte)) { essais.push(`${modele}:réflexion refusée`); statuts.delete(400); reflexion = false; continue; }
      break;
    }
    if (![404, 429, 500, 502, 503, 504].includes([...statuts].at(-1) ?? 0)) break;   // clé refusée : inutile d'essayer un autre modèle
  }
  // La cause la plus parlante, pas seulement la dernière.
  const message = statuts.has(429) ? "Quota gratuit de l'assistant atteint, réessayer plus tard."
    : /API_KEY_INVALID/.test(motifs) || statuts.has(400) ? "Clé de l'assistant refusée : vérifier GEMINI_API_KEY dans Vercel."
    : statuts.has(403) ? "Clé de l'assistant sans accès à l'API (PERMISSION_DENIED)."
    : statuts.has(503) || statuts.has(500) || statuts.has(504) ? "Le service de l'assistant est surchargé : réessayer dans quelques minutes."
    : statuts.has(404) ? "Aucun modèle de l'assistant n'est disponible : régler GEMINI_MODELE dans Vercel."
    : "Assistant indisponible.";
  return Response.json({ erreur: message, essais }, { status: 502 });
}

/** Les modèles « flash » ouverts à cette clé, du plus récent au plus ancien (gardés en mémoire une heure). */
let catalogue: { t: number; noms: string[] } | null = null;
async function modelesDisponibles(cle: string): Promise<string[]> {
  if (catalogue && Date.now() - catalogue.t < 3600e3) return catalogue.noms;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
      { headers: { "x-goog-api-key": cle }, signal: AbortSignal.timeout(6e3) });
    if (!r.ok) return [];
    const d = await r.json() as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
    const noms = (d.models ?? [])
      .filter(m => m.supportedGenerationMethods?.includes("generateContent"))
      .map(m => m.name.replace(/^models\//, ""))
      .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|thinking|exp|-\d{3}$/.test(n))
      .sort((a, b) => Number(/preview|lite/.test(a)) - Number(/preview|lite/.test(b)) || version(b) - version(a));
    catalogue = { t: Date.now(), noms };
    return noms;
  } catch { return []; }
}

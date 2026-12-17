// Fonction Vercel : l'assistant du simulateur.
//
// La clé reste ici, côté serveur (réglages Vercel → Environment Variables) :
//   GEMINI_API_KEY   clé d'API (Google AI Studio)
//   GEMINI_MODELE    facultatif, nom du modèle (sinon : gemini-2.5-flash, gemini-flash-latest, gemini-2.5-flash-lite)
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

  // Le modèle demandé, puis des modèles de secours si un nom a été retiré par le fournisseur.
  const modeles = [...new Set([process.env.GEMINI_MODELE?.trim(), "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-flash-lite"].filter(Boolean) as string[])];
  let statut = 0, motif = "";
  for (const modele of modeles) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modele)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cle },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: CONSIGNE }] },
        contents: [{ role: "user", parts: [{ text: `DIAGNOSTIC DU SIMULATEUR\n${contexte}\n\nQUESTION DE L'ÉTUDIANT\n${question}` }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
      }),
    });
    if (r.ok) {
      const d = await r.json();
      const reponse = d?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("").trim();
      if (reponse) return Response.json({ reponse });
      statut = 502; motif = "réponse vide (" + (d?.candidates?.[0]?.finishReason ?? "?") + ")";
      console.error("assistant", modele, motif);
      continue;
    }
    statut = r.status;
    const texte = await r.text();
    motif = (texte.match(/"status":\s*"([A-Z_]+)"/)?.[1] ?? "") + " " + (texte.match(/"reason":\s*"([A-Z_]+)"/)?.[1] ?? "");
    console.error("assistant", modele, r.status, texte.slice(0, 600));   // visible dans les journaux Vercel
    if (![404, 500, 503].includes(r.status)) break;                       // modèle introuvable ou surchargé : essayer le suivant
  }
  const message = statut === 429 ? "Quota de l'assistant atteint, réessayer plus tard."
    : /API_KEY_INVALID/.test(motif) || statut === 400 && /INVALID_ARGUMENT/.test(motif) ? "Clé de l'assistant refusée : vérifier GEMINI_API_KEY dans Vercel."
    : statut === 403 ? "Clé de l'assistant sans accès à l'API (PERMISSION_DENIED)."
    : statut === 404 ? "Aucun des modèles de l'assistant n'est disponible : régler GEMINI_MODELE dans Vercel."
    : statut === 503 || statut === 500 ? "Le service de l'assistant est surchargé : réessayer dans quelques minutes."
    : "Assistant indisponible.";
  return Response.json({ erreur: message, code: statut, motif: motif.trim() }, { status: 502 });
}

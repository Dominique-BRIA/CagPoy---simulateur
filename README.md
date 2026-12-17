# Simulateur CagPoY

Simulateur pédagogique du projet **CagPoY** (Cartographie Pollinique de Yaoundé), dans l'esprit de Cisco Packet Tracer : on pose les équipements, on tire les câbles, on configure chaque appareil, et on suit chaque trame du capteur jusqu'à la base de données.

## Le principe : ce qui marche ici marche en vrai

Le simulateur n'imite pas le projet, il **exécute son vrai code** :

| Élément du projet | Dans le simulateur |
|---|---|
| Décodeur ChirpStack `codec-cagpoy.js` | exécuté tel qu'il est collé dans le profil d'appareil |
| Blocs Node-RED (`flows.json`) | les blocs « contrôler », « mettre en forme », « défauts signalés » exécutés tels quels |
| Réglages du nœud `config.h` | mêmes noms, mêmes valeurs par défaut ; le programme n'agit qu'après téléversement |
| Format de la trame `trame.h` | même encodage, octet par octet |
| Tables et vues de la base | mêmes règles (doublons, état des nœuds, silences) |
| Messages du moniteur série, de l'outil Arduino, du lanceur | repris du programme réel |

Le script `scripts/importer-projet.mjs` copie ce code depuis le dépôt du projet CagPoY dans `src/projet/genere.json`. À relancer après chaque modification du projet : `npm run importer`.

## Ce qu'on peut faire

- Câbler le nœud broche par broche : tensions, polarité, composants qui grillent (OPC-R2 sur un MT3608 resté à 12 V, batterie inversée, 5 V sur une broche…).
- Configurer la passerelle, le réseau Wi-Fi, le serveur (pare-feu, adresse fixe), ChirpStack (profil, codec, appareils), le poste de programmation.
- Suivre les trames en temps réel ou pas à pas, couche par couche (radio LoRa, LoRaWAN, UDP, MQTT, SQL).
- Vérifier le montage avec le vérificateur de règles, qui renvoie à la section du guide de montage.
- Faire les tests unitaires (mode diagnostic du nœud, multimètre) et les tests d'intégration.
- S'entraîner sur des exercices de dépannage.

## Développement

```bash
npm install
npm run dev        # serveur de développement
npm test           # tests du moteur (Vitest)
npm run build      # version de production dans dist/
```

Organisation :

- `src/simulation/` : le moteur (électricité, radio, réseau, nœud, ChirpStack, Node-RED, base), les règles, les scénarios ;
- `src/projet/` : le code importé du vrai projet ;
- `scripts/` : l'import du projet.

Les montages et la progression sont gardés dans le navigateur (IndexedDB) ; un montage s'exporte en fichier pour le partager.

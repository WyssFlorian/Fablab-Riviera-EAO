# Architecture

```
 Navigateur du membre                     Cloudflare (plan gratuit)              PC connecté (phase 4)
 ┌──────────────────────────┐   HTTPS   ┌────────────────────────────┐  Tunnel  ┌───────────────────────┐
 │ Application (GitHub Pages)│ ───────▶ │ Worker « eao-relais »       │ ───────▶ │ Moteur robuste Python │
 │  - format de projet       │          │  /sante                     │          │  KiCad, SKiDL,        │
 │  - moteur navigateur      │          │  /ia  → API Claude          │          │  Freerouting, DRC     │
 │    (JS + Pyodide, ph. 3)  │          │  /moteur/etat, /moteur/*    │          └───────────────────────┘
 └──────────────────────────┘          │  KV : quotas, inventaire    │
                                        └────────────────────────────┘
```

## Application web (`src/`)

- Vite et TypeScript, sans framework, publiée sur GitHub Pages.
- `src/lib/projet.ts` : création, validation (schéma JSON + contrôles de cohérence), lecture et écriture du projet.
- `src/lib/pre-etude.ts` : questions de la pré-étude, invite pour Claude, lecture de la réponse et intégration du cahier des charges.
- `src/lib/ia.ts` : choix de la voie IA (artefact claude.ai, copier-coller, relais) et appel.
- `src/lib/pieces.ts` : inventaire (copie réduite), recherche locale (« 4k7 » = 4,7 kΩ), invite et lecture de la liste de pièces de Claude, références R1/C1…, liens de recherche web.
- `src/dialogue-ia.ts` : bloc « Demander à Claude » réutilisable (artefact, relais, copier-coller).
- `src/pieces-ui.ts` : étape 2, recherche dans les tiroirs et liste de pièces.
- `src/pre-etude-ui.ts` : questionnaire (pas à pas en débutant, compact en confirmé) et dialogue avec Claude.
- `scripts/construire-artefact.mjs` : version en un seul fichier HTML pour claude.ai.
- `src/lib/relais.ts` : appels au relais. L'adresse est fixée à la construction (`VITE_RELAIS_URL`).
- `src/lib/preferences.ts` : mode débutant ou confirmé et brouillon du projet, dans le stockage local du navigateur (facultatif).
- `src/modules.ts` : les sept étapes, avec astuce (débutant) et check-list (confirmé).

## Format de projet commun (`schema/projet-eao.schema.json`)

Un projet = un fichier JSON, versionné (`version` 0.1.x). Sections : `meta`, `besoins`, `composants` (avec toutes leurs broches), `netlist`, `carte`, `fabrication`, `verifications`, `historique`, et `boitier` (facultatif : dimensions intérieures, parois, couvercle, fixation, ouvertures ; le fichier `.3mf` calculé est rangé dans `fabrication.fichiers`).

En plus du schéma, `validerProjet` contrôle :

- références de composants uniques, nets uniques ;
- chaque connexion pointe vers un composant et une broche existants ;
- une broche n'appartient qu'à un seul net (sinon court-circuit) ;
- **toute broche d'alimentation ou de masse est reliée** (avertissement « à vérifier ») : leçon de la carte du canon à flammes, dont la masse de la Nano avait été oubliée sans que le contrôle le voie ;
- les pistes appartiennent à des nets existants, et aucune piste côté dessus sur une carte simple face.

Le moteur robuste (Python) lira le même fichier avec le même schéma (`jsonschema`).

## Relais (`worker/`)

| Route | Rôle |
| --- | --- |
| `GET /sante` | Version et présence de la clé API (sans la révéler) |
| `GET /moteur/etat` | Le moteur robuste répond-il ? Délai de 4 s, jamais d'erreur bloquante |
| `POST /ia` | Demande à Claude : `{ tache, messages, systeme? }` avec l'en-tête `x-code-membre` |

Choix du modèle par tâche (la page ne peut pas l'imposer) :

| Tâche | Modèle | Plafond de sortie |
| --- | --- | --- |
| pre-etude, carte, cnc, boitier | Claude Sonnet 5.5 | 3000 à 4000 tokens |
| programmation | Claude Sonnet 5.5 | 12 000 tokens |
| schema | Claude Opus 5.5 | 16 000 tokens |
| pieces, montage, test | Claude Haiku 5.5 | 200 à 4000 tokens |

Protections : code membre (secret `CODES_MEMBRES`), origines autorisées, quota par membre et par jour (KV `QUOTAS`, 40 par défaut), taille de demande limitée, cache automatique des invites, repli serveur en cas de refus à tort (Opus et Sonnet).

## Moteur robuste (`moteur/`, phase 4)

Serveur Python (FastAPI) sur le PC de l'atelier, joint uniquement par le relais (`POST /moteur/drc`,
`/moteur/fabrication`, `/moteur/netlist`, `/moteur/routage`, avec code membre ; le relais ajoute les
en-têtes Cloudflare Access). La page lui envoie le projet et les pastilles qu'elle a placées
(`src/lib/moteur.ts`, `geometrieCarte`). Il rend un contrôle exact (Shapely, continuité contre la
netlist du schéma), le Gerber, l'Excellon et le G-code Wegstr (méthode de la carte du canon), et la
netlist KiCad par SKiDL. Détails et installation : `moteur/README.md`.

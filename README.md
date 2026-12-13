# Fablab-Riviera · EAO

Logiciel d'électronique assistée par ordinateur du Fablab-Riviera : un·e membre décrit avec ses mots ce que sa carte doit faire, et le logiciel l'accompagne jusqu'au schéma, à la carte gravée sur la CNC du Fablab, à la soudure et au programme.

Adresse : **https://eao.fablab-riviera.ch**

## Où en est le projet

| Phase | Contenu | État |
| --- | --- | --- |
| 0. Fondations | Application, format de projet commun, relais Cloudflare, publication, tests | Fait |
| 1. Socle et pré-étude | Modes débutant et confirmé, questionnaire guidé, dialogue avec Claude, cahier des charges | Fait |
| 2. Recherche de pièces | Inventaire du Fablab, puis recherche web | Fait |
| 3a. Schéma | Schéma proposé par Claude, contrôle électrique (ERC), dessin SVG, netlist, règles 230 V | Fait |
| 3b. Carte et Gerber | Empreintes traversantes, placement automatique, routage simple face avec ponts, DRC, Gerber et perçages, conseils de placement par Claude | Fait |
| 3c à 3f. Suite de la chaîne | G-code CNC, montage, programmation, boîtier imprimé en 3D (3MF) | À venir |
| 4. Moteur robuste | KiCad, SKiDL, Freerouting sur le PC connecté | À venir |

Le numéro de version affiché en haut à droite, « V.2.<n> », est calculé à la construction à partir du dernier commit de fusion (`scripts/version.mjs`) : il se met à jour seul à chaque fusion. La version 2.0 (refonte de la navigation, audit UX du 13.12.2026) affiche V.2.0, les suivantes V.2.1, V.2.2…

Le plan complet (étapes, coûts, besoins Cloudflare) est dans le document « Fablab-Riviera – Plan de réalisation du logiciel EAO ».

## Organisation du dépôt

| Dossier | Rôle |
| --- | --- |
| `src/` | Application web (TypeScript, Vite), publiée sur GitHub Pages |
| `schema/` | Format de projet commun, lu et écrit par les deux moteurs |
| `exemples/` | Projet d'exemple valide |
| `inventaire/` | Copie publique de l'inventaire du Fablab (prix estimatif seulement, sans date, lien ni fournisseur d'achat), préparée par `scripts/reduire-inventaire.mjs` |
| `worker/` | Relais Cloudflare Worker : IA Claude, quotas, détection du moteur robuste |
| `tests/` | Tests du format (`node --test`) et de la page (Playwright, 1200 et 390 px) |
| `docs/` | Architecture et installation |

## Travailler sur le code

Il faut Node.js 22.18 ou plus récent.

```bash
npm install
npm run dev          # page locale sur http://localhost:5173
npm test             # tests du format de projet
npm run build        # construction dans dist/
npm run test:e2e     # tests de la page (construit d'abord avec npm run build)
npm run artefact     # version artefact claude.ai : dist-artefact/Fablab-Riviera-EAO-artefact.html

cd worker
npm install
npm test             # tests du relais
```

Pour brancher la page locale sur un relais, créez un fichier `.env.local` avec `VITE_RELAIS_URL=https://…` (adresse du relais).

## Principes

- **Jamais bloqué** : tout fonctionne dans le navigateur. Si le PC du moteur robuste répond, l'application l'utilise ; sinon elle continue en mode navigateur, avec un bandeau « à vérifier » et une check-list.
- **IA sans clé API ni frais pour le Fablab** (voir ci-dessous).
- **Secteur 230 V autorisé, jamais sans garde-fous** : avertissement, fusible et mise à la terre au schéma, contrôle du circuit par un membre expérimenté avant la première mise sous tension.
- **Le G-code, le Gerber et le 3MF du boîtier sont calculés**, jamais écrits par l'IA : Claude propose les paramètres (dimensions, ouvertures), la page calcule le fichier.
- **Un seul fichier par projet** (`.json`), décrit par `schema/projet-eao.schema.json`. Toutes les longueurs sont en millimètres.
- Tout est en français. Les membres sont tutoyé·es.

## L'IA : trois voies, aucune clé API

La même invite sert partout ; la réponse de Claude contient un bloc ```json (le cahier des charges) que la page lit et range dans le projet.

| Voie | Où | Qui paie |
| --- | --- | --- |
| **Artefact claude.ai** | La page publiée comme artefact. Claude répond avec le compte claude.ai de la personne qui l'ouvre (capacité « sample »). Chaque membre peut copier l'artefact dans son compte. | Le forfait Claude de la personne |
| **Copier-coller** | Partout, y compris sur eao.fablab-riviera.ch : la page prépare l'invite, la personne la colle dans claude.ai et recolle la réponse. | Le compte claude.ai de la personne (offre gratuite possible) |
| **Relais** (option) | Seulement si une clé API est un jour posée dans le relais et que la personne a un code membre. Aujourd'hui inactif. | Crédits API du Fablab |

Sans aucune IA, le questionnaire remplit déjà le cahier des charges.

## Licence

Code sous licence [MIT](LICENSE). Contenus et documentation sous licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr). Détails dans `LICENCE.md`.

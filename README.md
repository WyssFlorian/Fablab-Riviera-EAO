# Fablab-Riviera · EAO

Logiciel d'électronique assistée par ordinateur du Fablab-Riviera : un·e membre décrit avec ses mots ce que sa carte doit faire, et le logiciel l'accompagne jusqu'au schéma, à la carte gravée sur la CNC du Fablab, à la soudure et au programme.

Adresse prévue : **https://eao.fablab-riviera.ch** (à confirmer une fois le DNS en place).

## Où en est le projet

| Phase | Contenu | État |
| --- | --- | --- |
| 0. Fondations | Application, format de projet commun, relais Cloudflare, publication, tests | En cours |
| 1. Socle et pré-étude | Modes débutant et confirmé, dialogue IA guidé, cahier des charges | À venir |
| 2. Recherche de pièces | Inventaire du Fablab, puis recherche web | À venir |
| 3. Chaîne dans le navigateur | Schéma, carte et Gerber, G-code CNC, montage, programmation | À venir |
| 4. Moteur robuste | KiCad, SKiDL, Freerouting sur le PC connecté | À venir |

Le plan complet (étapes, coûts, besoins Cloudflare) est dans le document « Fablab-Riviera – Plan de réalisation du logiciel EAO ».

## Organisation du dépôt

| Dossier | Rôle |
| --- | --- |
| `src/` | Application web (TypeScript, Vite), publiée sur GitHub Pages |
| `schema/` | Format de projet commun, lu et écrit par les deux moteurs |
| `exemples/` | Projet d'exemple valide |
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

cd worker
npm install
npm test             # tests du relais
```

Pour brancher la page locale sur un relais, créez un fichier `.env.local` avec `VITE_RELAIS_URL=https://…` (adresse du relais).

## Principes

- **Jamais bloqué** : tout fonctionne dans le navigateur. Si le PC du moteur robuste répond, l'application l'utilise ; sinon elle continue en mode navigateur, avec un bandeau « à vérifier » et une check-list.
- **La clé API reste dans le relais** : la page n'envoie qu'un code membre. Le relais choisit le modèle selon la tâche et applique un quota par membre.
- **Le G-code et le Gerber sont calculés**, jamais écrits par l'IA.
- **Un seul fichier par projet** (`.json`), décrit par `schema/projet-eao.schema.json`. Toutes les longueurs sont en millimètres.
- Tout est en français. Les membres sont tutoyé·es.

## Licence

Contenus et documentation sous licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr). Licence du code : à confirmer (voir `LICENCE.md`).

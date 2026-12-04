# Moteur robuste de l'EAO Fablab-Riviera

Le « mode robuste » de l'EAO : un petit serveur Python sur le PC de l'atelier (l'ASUS ROG Ally),
joint par Cloudflare Tunnel **derrière le relais** `eao-relais`. La page n'en dépend jamais : s'il ne
répond pas, elle garde son calcul « fonctionnel mais à vérifier » dans le navigateur.

## Ce qu'il fait

| Route | Bibliothèque | Rôle |
| --- | --- | --- |
| `GET /sante` | | version et outils trouvés (Shapely, SKiDL, KiCad, Java, Freerouting) |
| `POST /drc` | Shapely | écarts entre cuivres, bord, et **continuité contre la netlist du schéma** |
| `POST /fabrication` | Shapely | Gerber, Excellon et G-code pour la CNC Wegstr |
| `POST /netlist` | SKiDL | netlist KiCad (`.net`) et script SKiDL du projet |
| `POST /schema` | SKiDL + KiCad | schéma KiCad (`.kicad_sch`, symboles officiels de KiCad 10) et contrôle électrique de KiCad ; le dessin de la page reste la référence |
| `POST /routage` | Freerouting | route un fichier Specctra `.dsn` et rend la session `.ses` (options à confirmer) |

La méthode de fabrication vient de la carte du canon à fausses flammes (décembre 2026), gravée avec
succès sur la Wegstr : isolation par contour du cuivre gonflé (2 passes, fraise V 0,20 mm,
Z −0,08 mm), un fichier par foret (serpentin par rangées de 2,54 mm), détourage par passes de 0,35 mm
avec 4 attaches, carte retournée (miroir gauche-droite), origine au coin bas gauche cuivre en haut,
Z0 à la surface du cuivre. Le logiciel Wegstr refuse les commentaires et `G21`, `G90`, `G17` :
chaque fichier est contrôlé (`controle_wegstr` dans la réponse).

Le contrôle de continuité part de la **netlist du schéma**, pas des nets des pastilles : une broche
du schéma sans pastille, ou une pastille sans piste vers son net, est une erreur (piège de la masse
de la Nano oubliée, que le contrôle du canon n'avait pas vu).

## Installation sur le PC de l'atelier (Windows)

Prérequis : Python 3.12, et si besoin KiCad 9 ou 10 et Java 25 (Freerouting 2.6 ne démarre pas avec Java 21). Voir
`installer-ally.ps1`, qui installe le moteur dans `%USERPROFILE%\eao\moteur` et le lance au
démarrage de la session. Aucun mot de passe n'est demandé par le script.

```powershell
cd moteur
py -3.12 -m venv .venv
.venv\Scripts\pip install -e .
.venv\Scripts\python -m eao_moteur      # écoute 127.0.0.1:8765
```

### Raccordement : tunnel privé Workers VPC (choix de Florian, 4.12.2026)

Pas d'adresse publique ni de DNS : seul le relais voit le moteur.

1. Tableau de bord Cloudflare → Workers VPC → Tunnels → Create, nom `eao-ally`. Le tableau de bord
   affiche la commande d'installation de `cloudflared` avec le jeton du tunnel : **Florian la lance
   lui-même** sur l'Ally (PowerShell administrateur). `cloudflared` 2025.7.0 ou plus récent, UDP 7844
   sortant autorisé (QUIC).
2. Workers VPC → VPC Services → Create : nom `eao-moteur`, tunnel `eao-ally`, hôte `127.0.0.1`,
   port HTTP `8765`. Noter le Service ID.
3. Dans `worker/wrangler.toml`, décommenter `[[vpc_services]]` avec ce Service ID (PR) : le relais
   appelle alors le moteur par la liaison `MOTEUR`, sans `MOTEUR_URL`.
4. Secret du relais `CODES_MEMBRES` : codes des membres autorisés à lancer un calcul sur le PC.

Variante sans Workers VPC (adresse publique) : `MOTEUR_URL` et les en-têtes Cloudflare Access
(`MOTEUR_ACCESS_ID`, `MOTEUR_ACCESS_SECRET`, facultativement `MOTEUR_JETON` = `EAO_JETON`).

Variables d'environnement du moteur : `EAO_PORT` (8765), `EAO_JETON`, `EAO_ORIGINES`,
`EAO_KICAD_CLI`, `EAO_JAVA`, `EAO_FREEROUTING` (chemin du `.jar`).

### Accès direct sur le PC de l'atelier (sans code membre)

Quand eao.fablab-riviera.ch est ouvert **sur l'Ally lui-même**, le bouton « Calculer sur le PC de
l'atelier » essaie d'abord `http://127.0.0.1:8765` : si le moteur répond, la page l'appelle
directement, sans relais ni code membre. Ailleurs, elle passe par le relais (code membre exigé).
Le moteur accepte seulement l'origine `https://eao.fablab-riviera.ch` (CORS et « Private Network
Access ») ; Chrome ou Edge peuvent demander une fois l'autorisation d'accéder aux applications de
l'appareil.

## Tests

```bash
pip install -e ".[test]"
python -m pytest -q tests
```

La donnée de test `tests/donnees/exemple.json` est l'exemple de la page, placé et routé par la page :
`npx tsx scripts/fixture-moteur.ts > moteur/tests/donnees/exemple.json`.

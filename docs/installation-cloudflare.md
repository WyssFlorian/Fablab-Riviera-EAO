# Mise en service (à faire par Florian)

Ces étapes demandent vos identifiants : Claude ne les fait pas à votre place. Ne collez jamais une clé ou un mot de passe dans une conversation.

## 1. GitHub Pages

1. Dans le dépôt : **Settings › Pages › Build and deployment › Source : GitHub Actions**.
2. Après la fusion de la première pull request, l'action « Publication GitHub Pages » publie la page sur `https://wyssflorian.github.io/Fablab-Riviera-EAO/`.

## 2. Sous-domaine chez Infomaniak

1. Dans le Manager Infomaniak, zone DNS de `fablab-riviera.ch`, ajoutez :
   `eao   CNAME   wyssflorian.github.io.`
2. Dans **Settings › Pages › Custom domain**, saisissez `eao.fablab-riviera.ch`, attendez la vérification, puis cochez **Enforce HTTPS**.

Rien d'autre ne change chez Infomaniak (messagerie comprise).

## 3. Relais Cloudflare Worker

Depuis le dossier `worker/` de votre copie du dépôt :

```bash
npm install
npx wrangler login                                  # connexion dans le navigateur
npx wrangler kv namespace create eao-quotas         # notez l'id affiché
```

Dans `worker/wrangler.toml`, décommentez le bloc `[[kv_namespaces]]` et collez l'id. Puis :

```bash
npx wrangler secret put ANTHROPIC_API_KEY           # collez la clé quand wrangler la demande
npx wrangler secret put CODES_MEMBRES               # par exemple : atelier-hiver,animation-2027 (le nom CODE_MEMBRES est aussi lu)
npx wrangler secret put CODE_INVENTAIRE             # code réservé au projet Inventaire : lit et vide la file des compléments, rien d'autre
npx wrangler deploy
```

Wrangler affiche l'adresse du relais, du type `https://eao-relais.<votre-sous-domaine>.workers.dev`.

## 4. Relier la page au relais

Dans le dépôt : **Settings › Secrets and variables › Actions › Variables › New repository variable** :
`RELAIS_URL` = l'adresse du relais (sans barre finale). Relancez ensuite l'action « Publication GitHub Pages ».

Les puces en haut de la page doivent afficher « Relais IA : prêt ».

## 5. Compte API Anthropic

1. Créez un compte sur la console API Anthropic (distinct de l'abonnement claude.ai).
2. Achetez des crédits (dès 5 USD) et fixez une **limite de dépense mensuelle**.
3. Créez une clé API nommée `eao-relais` et enregistrez-la seulement avec `wrangler secret put` (étape 3).

## Phase 4 (plus tard)

Le moteur robuste demandera une zone gérée par Cloudflare pour le tunnel : transfert des serveurs de noms de `fablab-riviera.ch` vers Cloudflare, ou petit domaine séparé (à décider).

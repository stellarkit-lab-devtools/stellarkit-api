# StellarKit API 🚀

<p align="center">
  <a href="README.md">English 🇺🇸</a> | <b>Français 🇫🇷</b> | <a href="README.es.md">Español 🇪🇸</a>
</p>

> **Note de traduction :** Ce document est une traduction du README anglais au commit `b40290c`. Le [README anglais](README.md) fait autorité. En cas de divergence, la version anglaise prévaut.

---

> Une API REST utilitaire pour les développeurs sur la blockchain Stellar — construite avec Express.js et le SDK Stellar officiel.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![Stellar](https://img.shields.io/badge/Stellar-SDK-blue)](https://stellar.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

## Qu'est-ce que StellarKit API ?

StellarKit API est un wrapper autour de l'API Horizon de Stellar, construit avec Express.js et la bibliothèque officielle `@stellar/stellar-sdk`. Elle normalise les réponses Horizon, fournit une structure REST claire et ajoute des endpoints pratiques pour les workflows les plus courants des développeurs Stellar.

Ce projet est idéal pour :

- Les développeurs web et mobiles qui construisent sur Stellar
- Les services côté serveur qui consomment des données de comptes et de transactions Stellar
- Les fournisseurs de portefeuilles ayant besoin d'une estimation de frais fiable et de résumés de comptes
- Les applications nécessitant des réponses API typées via les définitions TypeScript incluses

## Fonctionnalités Principales

- 🌐 **État du réseau et santé du ledger**
- 💰 **Estimation dynamique des frais** pour une tarification optimale des transactions
- 👥 **Agrégation des détails du compte** incluant les soldes, les signataires et les seuils
- 📜 **Historique des transactions paginé** et historique des opérations par compte
- 🪙 **Recherche de métadonnées d'actifs** et recherche d'émetteurs
- 🚫 **Middleware de sécurité intégré** avec limitation de débit, en-têtes helmet, CORS et HPP
- 🧪 **Couverture de tests** avec Jest et Supertest
- 📦 **Types TypeScript inclus** pour une intégration sécurisée dans les projets TypeScript

## Documentation

- [Getting Started Guide](docs/getting-started.md) — Configurer le projet et effectuer vos premiers appels API
- [Stellar Concepts Guide](docs/stellar-concepts.md) — Mapper les concepts Stellar aux endpoints StellarKit
- [SEP Integration Guide](docs/sep-integration.md) — Workflows SEP-10, SEP-24 et SEP-31 avec StellarKit
- [Anchor Integration Guide](docs/anchor-integration.md) — Workflow complet d'intégration d'anchor
- [Soroban Integration Guide](docs/soroban-integration.md) — Workflow de bout en bout pour les contrats Soroban
- [Code Patterns Guide](docs/code-patterns.md) — Modèles requis pour les nouveaux endpoints
- [Soroban Endpoints Guide](docs/soroban.md) — Endpoints pour les contrats Soroban
- [Production Deployment Guide](docs/deployment.md) — Déploiement en production
- [API Design Guidelines](docs/api-design.md) — Conventions de conception et modèles de réponse
- [Response Format Guide](docs/response-format.md) — Enveloppes de réponse standard et formats de données
- [Advanced Pagination Patterns](docs/pagination-patterns.md) — Pagination séquentielle, parallèle et streaming
- [Amounts and Precision Guide](docs/amounts-and-precision.md) — Pourquoi les montants sont des chaînes à sept décimales
- [Streaming Guide](docs/streaming.md) — Endpoints de streaming SSE et WebSocket
- [Webhooks Guide](docs/webhooks.md) — Enregistrement de webhooks, événements et vérification des signatures
- [Webhook Security Guide](docs/webhook-security.md) — Vérification des signatures HMAC-SHA256
- [Batch Endpoints Guide](docs/batch-endpoints.md) — APIs de traitement par lot
- [DEX Endpoints Guide](docs/dex-endpoints.md) — Les six endpoints DEX avec des exemples curl
- [DeFi Workflows Guide](docs/defi-guide.md) — Construction d'applications DeFi avec StellarKit
- [Compliance Endpoints Guide](docs/compliance-endpoints.md) — Endpoints de conformité et de risque
- [Network Endpoints Guide](docs/network-endpoints.md) — Endpoints réseau et de frais
- [Caching Strategy](docs/caching-strategy.md) — TTL de cache par endpoint
- [Logging Guide](docs/logging.md) — Niveaux de log et champs structurés
- [Error Reference](docs/error-reference.md) — Tous les types d'erreur et corrections suggérées
- [Error Codes](docs/error-codes.md) — Référence des codes de statut HTTP
- [Account Endpoints Guide](docs/account-endpoints.md) — Endpoints de compte regroupés par cas d'utilisation
- [Rate Limiting](docs/rate-limiting.md) — Limites par défaut et stratégies de réessai
- [FAQ](FAQ.md) — Questions fréquentes sur la configuration et la contribution
- [Analytics Endpoints Guide](docs/analytics-endpoints.md) — Endpoints d'analytiques de compte

## Référence de l'API

### Réseau

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/` | Liste les endpoints de l'API disponibles | — |
| GET | `/health` | Vérification de l'état du service | — |
| GET | `/health/live` | Sonde de vivacité (toujours 200, sans appels en amont) | — |
| GET | `/health/ready` | Sonde de disponibilité (200 quand la sonde Horizon est fraîche, 503 sinon) | — |
| GET | `/network-status` | Dernier ledger, frais et informations du protocole | `fresh` |
| GET | `/network-status/:sequence` | Données normalisées pour un ledger fermé (cache d'une heure) | `sequence` |
| GET | `/network/ledger-timing` | Analyser la cohérence du temps de fermeture du ledger | — |
| GET | `/network/ledgers/:sequence/transactions` | Transactions d'un ledger fermé (cache d'une heure) | `limit`, `order`, `cursor`, `includeFailed`, `fresh` |
| GET | `/network/validators` | Liste des validateurs actuels regroupés par organisation | `fresh` |
| GET | `/network/validator-quorum` | État actuel de la santé du quorum | `fresh` |
| GET | `/network/base-fee` | Frais de base actuels du réseau en stroops et XLM | `fresh` |
| GET | `/network/fee-percentiles` | Percentiles de distribution des frais de l'activité récente | `fresh` |
| GET | `/network/soroban-stats` | Part de Soroban dans les dernières 24h d'opérations, nombre d'invocations et revenus de frais Soroban | `fresh` |

### Frais

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/fee-estimate` | Niveaux de frais pour la soumission de transactions | `operations`, `fresh` |
| GET | `/fee-estimate/surge-status` | Détection de pic de frais et recommandations | `fresh` |
| GET | `/fee-estimate/trends` | Analyse des tendances de frais sur les 50 derniers ledgers (moy, min, max, direction de tendance et recommandation) | `fresh` |

### Compte

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/account/:id` | Détails du compte, soldes, décomposition des réserves | — |
| GET | `/account/:id/age` | Âge du compte et métriques de longévité | — |
| GET | `/account/:id/balances` | Soldes XLM et actifs | `native`, `assets` |
| GET | `/account/:id/native-balance` | Solde natif XLM uniquement | — |
| GET | `/account/:id/asset-balance/:assetCode/:assetIssuer` | Solde pour une ligne de confiance d'actif spécifique | — |
| GET | `/account/:id/sequence` | Numéro de séquence actuel | — |
| GET | `/account/:id/trustlines` | Lignes de confiance avec métadonnées d'actifs TOML résolues | `assetCode`, `sponsored` |
| GET | `/account/:id/trustline-history` | Événements du cycle de vie des lignes de confiance (créée, supprimée, limite mise à jour, autorisée, désautorisée, autorisée à maintenir les responsabilités) | `type`, `asset`, `limit`, `order`, `cursor` |
| GET | `/account/:id/payments` | Opérations de paiement et create_account | `limit`, `order`, `cursor`, `assetCode`, `assetIssuer` |
| GET | `/account/:id/funding-history` | Sources de financement du compte avec expéditeur, montant, actif et horodatage | — |
| GET | `/account/:id/trades` | Opérations DEX pour le compte | `limit`, `order`, `cursor`, `fresh` |
| GET | `/account/:id/offers` | Offres DEX ouvertes pour un compte | `limit`, `cursor` |
| GET | `/account/:id/offers-summary` | Totaux des offres ouvertes par actif (vente bloquée, achat engagé) et âge de l'offre la plus ancienne ; en cache | `fresh` |
| GET | `/account/:id/offer-history` | Opérations d'offres historiques | `limit`, `order`, `cursor` |
| GET | `/account/:id/analytics` | Analyses d'activité du compte : fréquence des transactions, horodatages premier/dernier vu et moyenne de transactions par jour | — |
| GET | `/account/:id/transaction-count` | Nombre total de transactions, horodatages première et dernière transaction | — |
| GET | `/account/:id/inactivity` | Jours depuis la dernière transaction et statut | — |
| GET | `/account/:id/funding-history` | Sources de financement initial triées par montant décroissant | — |
| GET | `/account/:id/volume` | Volume de transactions par actif sur une période de temps (défaut : 30 jours, max : 90 jours) | `days` (défaut : 30, max : 90) |
| GET | `/account/:id/portfolio` | Instantané financier complet : XLM, actifs avec prix DEX, valeur totale en XLM, offres ouvertes, positions LP | `fresh` |
| GET | `/account/:id/token-holdings` | Soldes d'actifs non natifs avec métadonnées TOML résolues (nom, description, image) | `fresh` |
| GET | `/account/:id/historical-balances` | Instantanés de solde au fil du temps reconstruits depuis l'historique des paiements et des opérations | `asset`, `interval`, `limit` |
| GET | `/account/:id/asset-diversity` | Concentration du portefeuille (HHI) avec niveau de diversité et répartition par actif | `fresh` |
| GET | `/account/:id/liquidity-contribution` | Contributions agrégées aux pools de liquidité : valeur déposée, valeur actuelle, frais gagnés | `fresh` |
| GET | `/account/:id/risk-score` | Score de risque calculé et facteurs contributifs | — |
| GET | `/account/:id/fee-spending` | Frais réseau payés, ventilés par type d'opération | `days` (défaut : 30, max : 90) |
| GET | `/account/:id/smart-contract-interactions` | Appels aux contrats Soroban (contractId, fonction, horodatage, succès) | `limit`, `cursor` |
| GET | `/account/:id/freeze-status/:assetCode/:assetIssuer` | Vérifier si un actif est gelé sur un compte | — |
| GET | `/account/:id/can-receive/:assetCode/:assetIssuer` | Vérifier si un compte peut recevoir un actif spécifique | — |
| GET | `/account/:id/receive-capacity` | Capacité de réception restante par actif détenu avant sa limite de ligne de confiance (absolue et en pourcentage) | — |
| GET | `/account/:id/balance-velocity` | Évolution du solde XLM sur des fenêtres de 24h/7j/30j, avec un signal quand le taux de 24h dépasse la moyenne historique de 2σ | — |
| GET | `/account/:id/signers` | Signataires du compte, leurs poids et configuration des seuils | — |
| GET | `/account/:id/subentry-health` | Utilisation des sous-entrées et capacité restante | — |
| GET | `/account/:id/sponsorship` | Relations de parrainage pour le compte — renvoie les entrées parrainées brutes et les comptes que ce compte parraine. **Préférer `/sponsorships` pour les nouvelles intégrations.** Remarque : les deux endpoints seront consolidés dans une future version (voir issue #19). | — |
| GET | `/account/:id/sponsorships` | **Préféré.** Résumé de parrainage typé avec les tableaux `sponsoredBy` et `sponsoring` ; chaque entrée inclut `type`, `address`, `sponsor` et `reserveAmount`. Plus structuré que `/sponsorship`. Remarque : sera consolidé avec `/sponsorship` dans une future version (voir issue #19). | — |
| GET | `/account/:id/claimable-balances/eligible` | Évalue chaque solde réclamable où le compte est un demandeur et les catégorise comme éligible, pas encore réclamable ou expiré. Voir la section [Soldes Réclamables](#comprendre-les-soldes-réclamables) pour les détails. | `limit`, `cursor`, `order`, `fresh` |
| GET | `/account/:id/pool-positions` | Positions dans les pools de liquidité et valeurs des parts | — |
| GET | `/account/:id/liquidity-contribution` | Contributions aux pools de liquidité par pool et totaux par actif (en cache) | `fresh` |
| GET | `/account/:id/pending-effects` | Opérations soumises n'ayant pas encore produit d'effets confirmés (jamais mis en cache) | — |
| GET | `/account/:id/historical-balances` | Instantanés de solde au fil du temps reconstruits depuis l'historique des paiements et des opérations | `asset` (`CODE:ISSUER`, défaut XLM), `resolution` (`7d`\|`30d`, défaut `7d`) |
| GET | `/account/:id/counterparties` | Contreparties de paiement fréquentes | — |
| GET | `/account/:id/payment-counterparty-risk` | Principales contreparties de paiement par txCount avec niveau de risque (`low`/`medium`/`high`) et facteurs de risque pour chacune | `limit` (défaut 10, max 20) |
| GET | `/account/:id/counterparty-summary` | Totaux par contrepartie envoyés/reçus, position nette, première/dernière interaction et txCount, triés par txCount | `limit` (défaut 20, max 100) |
| GET | `/account/:id/largest-transactions` | Transactions ayant déplacé le plus de XLM, triées par totalValueXLM décroissant | `direction` (`sent`\|`received`\|`both`, défaut `both`), `limit` (défaut 10, max 50) |
| GET | `/account/:id/transactions/search` | Rechercher des transactions par contenu de mémo | `memo`, `memo_type`, `limit`, `cursor`, `order` |
| POST | `/account/:id/multisig-plan` | Combinaisons de signataires pour chaque seuil | Corps : `availableSigners` |

### Transactions

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/transactions/:id` | Historique des transactions paginé pour un compte | `limit`, `order`, `cursor` |
| GET | `/transactions/:id/operations` | Historique des opérations paginé pour un compte | `limit`, `order`, `cursor` |
| POST | `/transactions/batch-status` | Vérifier le statut de confirmation de plusieurs hashes de transactions | Corps : `hashes` (max 20) |

### Actif

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/asset/:code/:issuer` | Métadonnées et statistiques de l'actif | `fresh` |
| GET | `/asset/:code/:issuer/holders` | Comptes détenant un actif, paginés | `limit`, `order`, `cursor` |
| GET | `/asset/:code/:issuer/holders/snapshot` | Exporte tous les détenteurs d'un actif en NDJSON ou CSV (émetteur exclu, soldes à sept décimales) | `format`, `minBalance`, `cursor` |
| GET | `/asset/:code/:issuer/distribution` | Concentration des détenteurs et coefficient de Gini | — |
| GET | `/asset/:code/:issuer/supply` | Décomposition de l'offre totale, circulante et bloquée | — |
| GET | `/asset/:code/:issuer/verify` | Vérifier l'émetteur via les flags, home_domain et stellar.toml | — |
| GET | `/asset/:code/:issuer/issuance-history` | Série temporelle des changements d'offre sur une période spécifiée | `resolution` (7d, 30d, 90d) |
| GET | `/asset/search` | Rechercher des actifs par code parmi tous les émetteurs | `code`, `limit` |

### DEX

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/dex/price/:sellAsset/:buyAsset` | Taux de change effectif via le meilleur chemin DEX | `amount` |
| GET | `/dex/best-path/:sourceAsset/:destAsset` | Chemin de conversion optimal avec taux estimé, glissement et sauts | `amount` |
| GET | `/dex/spread/:sellAsset/:buyAsset` | Écart bid-ask pour une paire de trading | — |
| GET | `/dex/depth/:sellAsset/:buyAsset` | Analyse complète de la profondeur du carnet d'ordres | — |
| GET | `/dex/order-book-depth/:sellAsset/:buyAsset` | Niveaux du carnet d'ordres avec volumes cumulatifs et écart | `depth` |
| GET | `/dex/imbalance/:sellAsset/:buyAsset` | Détection du déséquilibre de pression achat/vente | — |
| GET | `/dex/liquidity-concentration/:baseAsset/:counterAsset` | Pourcentage du volume bid et ask dans le 1%, 2% et 5% du prix médian (cache 30 s) | `fresh` |
| GET | `/dex/arbitrage/:assetCode/:assetIssuer` | Découverte de chemins d'arbitrage circulaire | — |
| GET | `/dex/top-markets` | Meilleurs marchés classés par activité de trading récente | `limit` |
| GET | `/dex/volume-leaders` | Principaux actifs classés par volume de trading 24h contre XLM (cache 5 min) | `limit` (défaut 10, max 50) |
| GET | `/dex/pool-share-value/:poolId/:shares` | Calculer la valeur équivalente des parts du pool dans les deux actifs de réserve | — |

### Pools de Liquidité

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/liquidity-pools` | Lister les pools de liquidité avec réserves normalisées, frais, parts et métadonnées de lignes de confiance | `limit`, `cursor`, `page`, `order`, `fresh` |
| GET | `/liquidity-pools/:id` | Détails du pool en direct depuis Horizon (réserves, frais, parts) | — |
| GET | `/liquidity-pools/:id/profitability` | Revenus de frais annualisés estimés | — |
| GET | `/liquidity-pools/:id/reserve-ratio` | Ratio de réserves et dérive par rapport à l'égalité | — |

### Soldes Réclamables

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/claimable-balances/:id/evaluate/:accountId` | Évaluer la réclamabilité pour un compte spécifique | — |

### Streaming

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| WS | `/stream/ledgers` | Mises à jour de ledger en temps réel via WebSocket | — |
| GET | `/stream/transactions/:id` | Transactions de compte en direct via SSE | — |
| GET | `/stream/payments/:id` | Événements de paiement en direct via SSE | — |

### Stellar TOML

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/stellar-toml/:domain` | Récupérer et analyser stellar.toml pour un domaine | — |

### Utilitaires

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/utils/friendbot/:accountId` | Alimenter un compte testnet via Friendbot | — |
| GET | `/utils/convert` | Convertir entre XLM et stroops | `xlm` ou `stroops` |
| GET | `/utils/validate-account` | Valider le format d'une clé publique Stellar | `id` |
| GET | `/utils/validate-asset` | Valider le format d'un code d'actif Stellar | `code` |
| GET | `/utils/memo` | Décoder un mémo brut d'Horizon | `type`, `value` |
| GET | `/utils/base64` | Encoder ou décoder des chaînes Base64 | `encode` ou `decode` |
| GET | `/utils/ledger-date` | Estimer la date de fermeture pour une séquence de ledger | `sequence` |
| GET | `/utils/keypair` | Générer une paire de clés testnet aléatoire | — |
| POST | `/utils/decode-xdr` | Décoder une enveloppe XDR de transaction en JSON | Corps : `xdr` |
| POST | `/utils/decode-transaction` | Décomposition lisible de la transaction (frais, source, séquence, limites de temps, mémo, opérations) | Corps : `xdr` |

### Cache

| Méthode | Chemin | Description | Paramètres de requête |
| ------- | ------ | ----------- | --------------------- |
| GET | `/cache/stats` | Statistiques de taux de réussite et de performance du cache | — |

## Contrats Intelligents Soroban

Soroban est la plateforme de contrats intelligents de Stellar pour exécuter des contrats WebAssembly (WASM) sur le ledger Stellar. Elle diffère des opérations Stellar traditionnelles car elle permet aux développeurs d'exécuter une logique de contrat programmable, au lieu de seulement soumettre des paiements, des mises à jour de lignes de confiance, des paramètres de compte et d'autres opérations de ledger intégrées.

Un contrat Soroban est référencé par un **ID de contrat**, qui est l'adresse utilisée pour invoquer le contrat après son déploiement. Le **hash WASM** du contrat est le résumé du binaire du contrat compilé et identifie de manière unique le code du contrat stocké et exécuté sur le réseau.

StellarKit API prend en charge l'inspection des contrats Soroban via trois endpoints : `GET /soroban/contract/:id` recherche les détails du contrat par ID de contrat, `GET /soroban/contract/:id/storage` renvoie les entrées de stockage d'instance du contrat, et `GET /soroban/contract/:id/functions` renvoie les noms de fonctions exportées, les types de paramètres et les types de retour analysés depuis l'ABI du contrat.

| Méthode | Chemin | Description | Paramètres de requête |
| ------ | ---- | ----------- | ------------ |
| GET | `/soroban/contract/:id/storage/entry` | Lit une entrée de stockage persistante, temporaire ou d'instance par clé | `keyType`, `key`, `durability`, `fresh` |

Consultez [docs/soroban.md](docs/soroban.md) pour une présentation complète avec des exemples curl et des réponses d'exemple.

## Ressources Soroban Supplémentaires

- [docs/sep-integration.md](docs/sep-integration.md) — Authentification SEP-10, transferts hébergés SEP-24 et workflows de paiement transfrontalier SEP-31 avec StellarKit.
- [docs/soroban.md](docs/soroban.md) — Endpoints pour les contrats Soroban.
- [docs/account-endpoints.md](docs/account-endpoints.md) — Endpoints de compte regroupés par cas d'utilisation avec exemples curl.
- [docs/webhooks.md](docs/webhooks.md) — Enregistrement de webhooks, événements, charges utiles, vérification des signatures, réessais et désenregistrement.
- [docs/webhook-security.md](docs/webhook-security.md) — Vérification des signatures de livraison HMAC-SHA256 (Node.js/Python/Go).
- [docs/webhook-implementation.md](docs/webhook-implementation.md) — Construction d'un récepteur de webhooks en Node.js/Express.
- [docs/batch-endpoints.md](docs/batch-endpoints.md) — APIs de lot, limites d'adresse/hash, erreurs par entrée.

## Structure du Projet

### Core Files

- `src/index.js` — point d'entrée de l'application
- `src/websocket.js` — helper WebSocket pour les données de streaming Stellar
- `src/config/` — configuration du réseau Stellar et paramètres TTL du cache
- `src/routes/` — gestionnaires de routes Express (21 fichiers)
- `src/services/` — services de cache, métriques, livraison de webhooks et interrogation d'événements de contrats
- `src/utils/` — helpers partagés pour le formatage, la validation, la mise en cache et la mise en forme des réponses
- `src/middleware/` — authentification par clé API, validation, gestion des erreurs, limitation de débit, assainissement et journalisation des requêtes
- `tests/` — plus de 170 fichiers de tests organisés en tests unitaires au niveau racine plus des sous-répertoires
- `types/index.d.ts` — définitions de types TypeScript exportées
- `docs/` — guides détaillés pour le déploiement, les webhooks, Soroban, le streaming et plus
- `examples/` — scripts de démonstration exécutables
- `scripts/` — scripts utilitaires pour développeurs
- `sdk/` — client SDK TypeScript
- `.github/` — workflow CI GitHub Actions et modèle de pull request

### src/routes/ — Express Route Handlers

Contient les implémentations d'endpoints (21 fichiers de routes). Toutes les routes importent l'instance du serveur Horizon partagée depuis `src/config/stellar.js` pour garantir une configuration SDK cohérente dans toute l'application.

### src/utils/ — Utility Helpers (30 Files)

Helpers partagés pour le formatage, la validation, le cache et la mise en forme des réponses.

| Fichier | Rôle |
|---------|------|
| `response.js` | Encapsule les données dans des enveloppes de réponse JSON de succès cohérentes avec métadonnées. |
| `validators.js` | Validateurs de paramètres de requête et d'ID de compte pour la pagination, les codes d'actifs et les adresses Stellar. |
| `errors.js` | Détecte et traduit les erreurs de délai d'attente Horizon et fournit des messages conviviaux. |
| `StellarKitError.js` | Classe d'erreur personnalisée pour une gestion cohérente des erreurs avec statut HTTP, type, détail et suggestions. |
| `cache.js` | Crée des instances NodeCache partagées pour l'état du réseau, les estimations de frais et les dépendances de contrats. |
| `logger.js` | Logger structuré basé sur Pino avec caviardage automatique des champs sensibles et verbosité basée sur l'environnement. |
| `horizonErrors.js` | Fournit des traductions en langage clair pour les codes d'erreur Horizon courants. |
| `horizonHealth.js` | Interroge Horizon et renvoie l'état de connectivité (ok/dégradé/inaccessible) pour les vérifications de santé. |
| `horizonStatusMapper.js` | Mappe les codes de résultat Horizon aux codes de statut HTTP correspondants. |
| `formatAmount.js` | Normalise les montants Stellar au format de chaîne à sept décimales fixes. |
| `formatBalance.js` | Formate les chaînes de solde Stellar avec des séparateurs de milliers. |
| `formatLedgerSequence.js` | Convertit les numéros de séquence de ledger au format entier cohérent. |
| `formatTransaction.js` | Formate les enregistrements de transactions Horizon en structure de charge utile SSE propre. |
| `parseStellarAmount.js` | Convertit les stroops (la plus petite unité de Stellar) en chaînes XLM à sept décimales. |
| `operationFormatter.js` | Normalise les enregistrements d'opérations Horizon en forme d'opération API cohérente. |
| `toCamelCase.js` | Convertit récursivement les clés d'objets snake_case en camelCase dans les structures imbriquées. |
| `memo.js` | Décode les mémos Stellar de base64 en texte UTF-8 ou hachages hexadécimaux. |
| `asset.js` | Analyse les chaînes d'actifs Stellar au format "CODE:ISSUER" en objets SDK Asset. |
| `assetHelpers.js` | Helpers utilitaires pour détecter les actifs XLM natifs dans différentes formes d'objets. |

### src/middleware/ — Request Processing (17 Files)

Fonctions middleware qui valident, transforment et traitent les requêtes.

| Fichier | Rôle |
|---------|------|
| `errorHandler.js` | Gestionnaire d'erreurs centralisé qui formate les erreurs Horizon/SDK en réponses JSON cohérentes. |
| `rateLimiter.js` | Limiteur de débit Express avec limites configurables par endpoint. |
| `requestLogger.js` | Enregistre les requêtes terminées avec méthode, chemin, statut, ID de requête et temps de réponse. |
| `requestId.js` | Génère ou valide les IDs de requête entrants avec repli UUID et vérification des patterns d'injection. |
| `sanitize.js` | Supprime les espaces blancs et les octets nuls des params/query ; valide la longueur et les patterns d'injection. |
| `apiKeyAuth.js` | Middleware d'authentification par clé API optionnel qui valide l'en-tête X-API-Key. |
| `restrictHttpMethods.js` | Rejette les méthodes HTTP non prises en charge (seuls GET, POST, DELETE, PATCH autorisés ; renvoie 405). |
| `contentTypeValidator.js` | Exige l'en-tête Content-Type "application/json" pour les requêtes POST et PATCH (rejet 415). |
| `bodySizeLimit.js` | Applique une taille maximale de corps de requête (défaut 10 Ko) configurable. |
| `coerceQueryParams.js` | Convertit les paramètres de requête (limit, operations, fresh) de chaînes en entiers/booléens. |
| `normalizeAssetCode.js` | Met en majuscules le code d'actif dans les params de route et de requête pour un traitement cohérent. |
| `rejectDuplicateQueryParams.js` | Empêche la pollution des paramètres HTTP en rejetant les requêtes avec des clés de requête dupliquées. |
| `validateRouteParams.js` | Valide que les params de route requis ne sont pas vides et enregistre les gestionnaires de validation de params. |
| `etag.js` | Génère des ETags depuis les corps de réponse et renvoie 304 Not Modified si le If-None-Match du client correspond. |
| `metricsCollector.js` | Intercepte les réponses et transmet le code de statut, le temps de réponse et les en-têtes de cache au service de métriques. |
| `routeCounter.js` | Middleware de compteur de requêtes par route qui suit les totaux par pattern "METHOD /chemin". |
| `webhookSignatureAuth.js` | Valide les signatures de webhooks HMAC-SHA256 avec support optionnel de rotation des secrets. |

## Getting Started

Nouveau sur Stellar ou cette API ? Commencez avec le **[Guide de Démarrage](docs/getting-started.md)** pour des instructions étape par étape. Consultez également le **[Glossaire](docs/glossary.md)** pour des explications de la terminologie spécifique à Stellar.

### Prerequisites

- Node.js >= 18
- npm >= 9

### Installation

```bash
git clone https://github.com/stellarkit-lab-devtools/stellarkit-api.git
cd stellarkit-api
npm install
cp .env.example .env
```

### Configuration

Ouvrez `.env` et configurez vos variables d'environnement :

```env
STELLAR_NETWORK=testnet
PORT=3000
```

Les valeurs acceptées pour `STELLAR_NETWORK` sont `testnet` et `mainnet`.

### Run the API

```bash
# Développement avec rechargement automatique
npm run dev

# Production
npm start
```

Visitez `http://localhost:3000` après le démarrage.

## Environment Variables Reference

| Variable | Défaut | Description | Requise |
| -------- | ------ | ----------- | ------- |
| `STELLAR_NETWORK` | `testnet` | Réseau Stellar cible. Valeurs acceptées : `testnet` ou `mainnet`. Contrôle quel serveur Horizon est utilisé et bloque les endpoints exclusifs au testnet comme Friendbot. | ⬜ Non |
| `HORIZON_URL` | _(dérivé de `STELLAR_NETWORK`)_ | Remplace l'URL du serveur Horizon. Quand omis, utilise l'URL publique SDF standard pour le réseau sélectionné selon `STELLAR_NETWORK`. | ⬜ Non |
| `SOROBAN_RPC_URL` | _(testnet uniquement)_ | URL du serveur RPC Soroban, utilisée par les endpoints `/soroban/*`. Par défaut `https://soroban-testnet.stellar.org` sur testnet. Pas de défaut sur mainnet. | ⬜ Non |
| `PORT` | `3000` | Port TCP sur lequel le serveur Express écoute. | ⬜ Non |
| `NODE_ENV` | `development` | Environnement d'exécution. Définir sur `production` pour activer la journalisation HTTP combinée et les messages d'erreur assainis. Définir sur `test` pour supprimer la sortie console pendant les exécutions de tests. | ⬜ Non |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Durée de la fenêtre de limitation de débit, en millisecondes. Voir [Limitation de Débit](docs/rate-limiting.md). | ⬜ Non |
| `RATE_LIMIT_MAX` | `100` | Nombre maximum de requêtes autorisées par adresse IP par fenêtre de limitation de débit. S'applique au limiteur de débit global. | ⬜ Non |
| `CACHE_TTL_MS` | `5000` | Durée de vie du cache en millisecondes pour les endpoints `/network-status` et `/fee-estimate`. | ⬜ Non |
| `CACHE_TTL_CONTRACT_STORAGE_MS` | `15000` | Durée de vie du cache en millisecondes pour l'endpoint `/soroban/contract/:id/storage`. | ⬜ Non |
| `REQUIRE_API_KEY` | `false` | Active l'authentification par clé API. Quand vrai, les clients doivent fournir une clé API valide via l'en-tête X-API-Key. | ⬜ Non |
| `API_KEYS` | _(vide)_ | Liste de clés API valides séparées par des virgules. Requise quand REQUIRE_API_KEY=true. | ⬜ Non |

> Toutes les variables sont optionnelles — le serveur démarre avec des valeurs par défaut raisonnables quand aucune n'est définie. Définissez `STELLAR_NETWORK=mainnet` explicitement avant le déploiement en production pour éviter de pointer accidentellement vers le testnet.

## Stellar Terminology

Nouveau sur Stellar ? Consultez le **[Glossaire](docs/glossary.md)** pour des explications en langage clair des stroops, lignes de confiance, soldes réclamables, anchors, pools de liquidité et autres concepts clés.

## Understanding Stellar Account Reserves

Stellar exige que tous les comptes maintiennent un **solde minimum de XLM** pour exister sur le ledger. Ce mécanisme décourage le spam sur le ledger et garantit que le réseau reste efficace.

- **Réserve de Base :** L'unité fondamentale de réserve sur Stellar, actuellement fixée à **0,5 XLM**.
- **Réserve de Compte :** Pour être activé, un compte doit détenir au moins **2 réserves de base** (1 XLM).
- **Réserve de Sous-entrée :** Chaque élément qu'un compte possède (comme une ligne de confiance pour un nouvel actif, une offre ouverte, une entrée de données ou un signataire supplémentaire) est appelé une sous-entrée. Chaque sous-entrée augmente le solde minimum requis du compte de **1 réserve de base** (0,5 XLM).

### Example Calculation

Si un compte est financé et détient **3 lignes de confiance**, son solde minimum est calculé comme suit :

- **Base du compte :** 2 réserves de base = 1 XLM
- **3 Lignes de confiance :** 3 sous-entrées × 0,5 XLM = 1,5 XLM
- **Solde Minimum Total :** 2,5 XLM

### Spendable Balance

Le **solde disponible** d'un compte est la quantité de XLM qu'il peut librement transférer ou dépenser. Il est calculé comme suit :
`Solde Disponible = Solde Total - Solde Minimum - Responsabilités`

L'endpoint `GET /account/:id` de cette API calcule et renvoie automatiquement à la fois le `minimumBalance` et le `spendableBalance` pour tout compte Stellar.

## Multisig and Account Thresholds

Les comptes Stellar peuvent être configurés avec plusieurs signataires et un système de seuils qui contrôle quelles transactions sont autorisées. Chaque signataire a un **poids**, et le compte a également trois seuils de transaction :

- **Seuil bas** pour les opérations simples comme les lectures de compte, les mises à jour de données et la gestion des lignes de confiance.
- **Seuil moyen** pour les opérations typiques de paiement et d'offre.
- **Seuil élevé** pour les actions sensibles comme la définition des options de compte, l'ajout/suppression de signataires ou la modification des seuils.

### Signer Weights and Combined Weight

Chaque signataire sur un compte contribue avec son poids configuré pour autoriser une transaction. Stellar évalue le poids combiné de tous les signataires qui signent une transaction et le compare au seuil requis par l'opération.

### Working with Multisig Accounts in StellarKit API

StellarKit API expose les détails de la multi-signature du compte via des endpoints dédiés :

- `GET /account/:id/signers` renvoie les signataires actuels du compte et leurs poids.
- `POST /account/:id/multisig-plan` renvoie le plan de seuil du compte et comment les signataires contribuent aux exigences de seuil bas, moyen et élevé.

## Understanding Claimable Balances

Un **solde réclamable** est une entrée de ledger Stellar qui retient des fonds au nom d'un ou plusieurs futurs destinataires sans exiger que ces destinataires existent sur le réseau ou prennent des mesures à l'avance.

### How Claimable Balances Differ from Regular Payments

Avec une opération de `payment` normale, le compte de destination doit déjà exister, doit avoir une ligne de confiance pour les actifs non natifs, et reçoit les fonds immédiatement. Un solde réclamable supprime ces trois contraintes.

### Predicates — Controlling When Funds Can Be Claimed

Chaque demandeur dans un solde réclamable est associé à un **prédicat** — une règle qui détermine si la réclamation est autorisée à un moment donné. Stellar prend en charge cinq types de prédicats qui peuvent être imbriqués pour construire des conditions arbitrairement complexes.

#### Unconditional

```
{ "unconditional": true }
```

Le demandeur peut réclamer le solde **à tout moment**, sans restrictions.

#### Time-Based: `abs_before`

```
{ "abs_before": "2026-12-31T23:59:59Z" }
```

La réclamation doit avoir lieu **avant** l'horodatage spécifié.

#### Time-Based: `abs_after`

```
{ "abs_after": "2026-06-01T00:00:00Z" }
```

La réclamation n'est autorisée qu'**à partir de** l'horodatage spécifié.

#### Compound: `and`

```json
{
  "and": [
    { "abs_after": "2026-06-01T00:00:00Z" },
    { "abs_before": "2026-12-31T23:59:59Z" }
  ]
}
```

**Les deux** sous-prédicats doivent être vrais en même temps.

#### Compound: `or`

```json
{
  "or": [{ "abs_after": "2026-06-01T00:00:00Z" }, { "unconditional": true }]
}
```

**Au moins un** des sous-prédicats doit être vrai.

#### Compound: `not`

```json
{
  "not": { "abs_before": "2026-06-01T00:00:00Z" }
}
```

Inverse le prédicat interne.

### Practical Use Cases

| Cas d'utilisation | Comment les Soldes Réclamables aident |
| ----------------- | ------------------------------------- |
| **Intégration de nouveaux utilisateurs** | Envoyer des tokens à une clé publique qui n'existe pas encore. |
| **Calendriers d'acquisition** | Créer un solde avec un prédicat `abs_after` défini à la date d'acquisition. |
| **Promotions à durée limitée** | Utiliser un prédicat `and` combinant `abs_after` (début) et `abs_before` (expiration). |
| **Séquestre / libération conditionnelle** | L'expéditeur et un médiateur sont tous deux des demandeurs avec des prédicats distincts. |
| **Subventions récurrentes** | Créer plusieurs soldes réclamables avec des dates `abs_after` échelonnées. |

### Claimable Balance Endpoints in StellarKit API

| Endpoint | Description |
| -------- | ----------- |
| `GET /account/:id/summary` | Renvoie les soldes réclamables ouverts du compte avec les transactions récentes, les offres ouvertes et les détails du compte. |
| `GET /account/:id/claimable-balances/eligible` | Évalue chaque solde réclamable où le compte est un demandeur et les catégorise comme **éligible**, **pas encore réclamable** ou **expiré**. |

## Understanding Liquidity Pools

Les Pools de Liquidité de Stellar sont des teneurs de marché automatisés (AMM) qui permettent des échanges d'actifs décentralisés. Ce guide explique comment les pools fonctionnent, comment les fournisseurs de liquidité gagnent des frais et les concepts fondamentaux derrière la mécanique des pools.

### What is a Liquidity Pool?

Un pool de liquidité est un contrat de ledger intelligent qui détient des réserves de valeur égale de deux actifs et facilite les échanges entre eux. Au lieu de dépendre d'un opérateur de carnet d'ordres central, le pool utilise un algorithme de tarification automatisé pour exécuter les transactions et récompenser les fournisseurs de liquidité.

### Pool Shares and Ownership

Lorsque vous déposez des actifs dans un pool de liquidité, vous recevez des **jetons de parts du pool** proportionnels à votre contribution. Ces parts représentent votre participation dans les deux réserves.

### Reserve Ratios and the 50/50 Rule

Les pools de liquidité de Stellar maintiennent un **ratio de réserves 50/50** par valeur. Lorsqu'un utilisateur échange un actif contre un autre, le pool ajuste les prix selon la formule du produit constant.

### Fee Mechanics

Chaque échange dans un pool de liquidité entraîne des **frais de trading**, généralement **0,3%**. Ces frais sont prélevés sur le montant d'entrée et distribués à tous les détenteurs de parts du pool proportionnellement à leur propriété.

### Liquidity Pool Endpoints in StellarKit API

| Endpoint | Description |
| -------- | ----------- |
| `GET /liquidity-pools` | Récupère une liste paginée de pools de liquidité avec des détails de réserves normalisés et des informations de frais. |
| `GET /liquidity-pools/:id` | Récupère des informations détaillées sur un pool spécifique, incluant les réserves, le nombre de parts et les points de base des frais. |
| `GET /account/:id/pool-positions` | Renvoie toutes les positions dans les pools de liquidité pour un compte avec les valeurs de parts calculées et les réserves équivalentes. |
| `GET /dex/pool-share-value/:poolId/:shares` | Calcule la valeur équivalente d'un nombre spécifique de parts de pool dans les deux actifs de réserve. |

## API Overview

### `GET /`

Renvoie une liste des endpoints d'API disponibles et une brève description.

### `GET /health`

Renvoie l'état de santé de base du service.

### `GET /network-status`

Renvoie les informations actuelles du réseau Stellar, les données du dernier ledger, les paramètres de frais et la version du protocole.

### `GET /fee-estimate`

Calcule une estimation de frais pour une transaction en utilisant les frais de base actuels du réseau et le nombre d'opérations demandé.

### `GET /account/:id`

Récupère les détails du compte, les soldes, les signataires, les seuils, les flags et le solde disponible pour la clé publique Stellar donnée.

### `GET /account/:id/balances`

Renvoie les détails de solde du compte pour XLM et tous les actifs non natifs.

### `GET /account/:id/native-balance`

Renvoie uniquement le solde natif XLM avec les responsabilités d'achat et de vente.

### `GET /account/:id/sequence`

Renvoie le numéro de séquence actuel pour un compte.

### `GET /account/:id/age`

Renvoie l'âge du compte, le ledger de création et la catégorie de maturité.

### `GET /account/:id/trustlines`

Renvoie toutes les lignes de confiance du compte avec les métadonnées TOML résolues depuis le domaine principal de l'émetteur.

### `GET /account/:id/summary`

Renvoie un résumé compact du compte adapté aux tableaux de bord et aux vues rapides.

### `GET /account/:id/payments`

Liste les paiements et les transferts d'actifs pour le compte.

### `GET /account/:id/funded-accounts`

Liste les comptes créés par ce compte via des opérations `create_account`.

### `GET /account/:id/trades`

Renvoie les transactions exécutées par le compte sur le DEX Stellar.

### `GET /account/:id/offers`

Renvoie les offres DEX ouvertes pour le compte.

### `GET /account/:id/offer-history`

Renvoie les opérations d'offres historiques (créer, mettre à jour, supprimer) pour le compte.

### `GET /account/:id/risk-score`

Renvoie un score de risque calculé et les facteurs contributifs pour le compte.

### `GET /account/:id/inactivity`

Renvoie les jours depuis la dernière transaction du compte et une étiquette de statut (`active`, `idle` ou `dormant`).

### `GET /account/:id/analytics`

Renvoie des analyses d'activité de compte de base dérivées de l'historique des transactions du compte.

### `GET /account/:id/subentry-health`

Renvoie l'utilisation des sous-entrées, la capacité restante et un niveau d'avertissement quand il s'approche de la limite du protocole.

### `GET /account/:id/sponsorship`

> **Remarque :** Les deux `/sponsorship` et `/sponsorships` seront consolidés dans une future version (issue #19). Pour les nouvelles intégrations, préférez `/sponsorships`.

Renvoie les relations de parrainage — entrées sur ce compte parrainées par d'autres, et comptes que ce compte parraine.

### `GET /account/:id/sponsorships`

> **Endpoint préféré.** Sera consolidé avec `/sponsorship` dans une future version (issue #19).

Renvoie un résumé de parrainage typé avec les tableaux `sponsoredBy` et `sponsoring`.

### `GET /account/:id/freeze-status/:assetCode/:assetIssuer`

Vérifie si une ligne de confiance d'actif spécifique est gelée ou partiellement gelée sur le compte.

### `GET /account/:id/can-receive/:assetCode/:assetIssuer`

Vérifie si le compte peut actuellement recevoir un actif spécifique (la ligne de confiance existe, est autorisée et a de la capacité disponible).

### `GET /account/:id/volume`

Renvoie le volume de transactions ventilé par actif sur les N derniers jours (défaut : 30, max : 90).

### `GET /account/:id/pool-positions`

Renvoie toutes les positions dans les pools de liquidité pour le compte avec les valeurs de parts calculées et les réserves équivalentes.

### `GET /account/:id/counterparties`

Renvoie les contreparties de paiement les plus fréquentes pour le compte.

### `GET /account/:id/transactions/search`

Recherche l'historique des transactions filtré par contenu de mémo.

### `POST /account/:id/multisig-plan`

Calcule les combinaisons minimales de signataires nécessaires pour satisfaire chaque seuil.

### `GET /transactions/:id`

Récupère l'historique des transactions pour un compte, avec pagination.

### `GET /transactions/:id/operations`

Récupère l'historique des opérations pour un compte, avec pagination.

### `POST /transactions/batch-status`

Vérifie le statut de confirmation de jusqu'à 20 hashes de transactions en une seule requête.

### `GET /asset/:code/:issuer`

Renvoie les métadonnées et statistiques pour un actif Stellar spécifique.

### `GET /asset/search?code=:code`

Recherche des actifs par code et renvoie les résultats correspondants, incluant les détails de l'émetteur.

## Common Horizon Errors

Voici les codes de résultat de transactions et d'opérations Horizon courants que les développeurs peuvent rencontrer lors de la soumission de transactions au réseau Stellar.

| Code d'erreur | Signification | Comment le corriger |
| ------------- | ------------- | ------------------- |
| `tx_bad_seq` | Le numéro de séquence de la transaction ne correspond pas au numéro de séquence actuel du compte. | Rechargez le compte source depuis Horizon avant de construire la transaction, puis reconstruisez-la et signez-la avec le dernier numéro de séquence. |
| `tx_insufficient_fee` | Les frais de transaction sont trop faibles pour le nombre d'opérations ou les conditions actuelles du réseau. | Augmentez les frais de transaction, utilisez les frais de base actuels de Horizon et multipliez-les par le nombre d'opérations dans la transaction. |
| `op_no_trust` | Le compte de destination n'a pas de ligne de confiance pour l'actif envoyé. | Faites créer une ligne de confiance pour l'actif au compte de destination avant d'envoyer le paiement. |
| `op_line_full` | La ligne de confiance de destination existe mais n'a pas assez de limite restante pour recevoir l'actif. | Demandez au compte de destination d'augmenter sa limite de ligne de confiance ou réduisez le montant du paiement. |
| `op_no_destination` | Le compte de destination n'existe pas sur le réseau. | Créez d'abord le compte avec une opération `createAccount`, ou confirmez que la clé publique de destination est correcte. |
| `tx_bad_auth` | La transaction manque d'une signature requise ou a une signature invalide. | Signez avec tous les signataires requis pour le compte source et les opérations, et confirmez que la bonne phrase de passe réseau est utilisée. |
| `op_underfunded` | Le compte source n'a pas assez de fonds pour effectuer l'opération. | Ajoutez des fonds au compte source, réduisez le montant de l'opération, ou tenez compte des frais et des exigences de réserve minimum. |
| `op_low_reserve` | L'opération laisserait le compte en dessous de sa réserve minimum requise de XLM. | Gardez plus de XLM dans le compte, supprimez les sous-entrées inutilisées, ou réduisez l'opération pour que le compte reste au-dessus de la réserve minimum. |

## Response Structure

Tous les endpoints de StellarKit API suivent une enveloppe de réponse JSON standardisée.

### Success Response Envelope

Chaque réponse réussie inclut la structure suivante :

```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

#### Non-Paginated Success Example

```json
{
  "success": true,
  "data": {
    "accountId": "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN",
    "sequence": "12345678",
    "xlm": {
      "balance": "100.0000000",
      "minimumBalance": "1.0000000",
      "spendableBalance": "99.0000000"
    }
  },
  "meta": {}
}
```

#### Paginated Success Example

```json
{
  "success": true,
  "data": [{ "id": "txn_001", "type": "payment", "amount": "50.0000000" }],
  "meta": {
    "cursor": "eyJpZCI6InR4bl8wMDIifQ==",
    "limit": 10,
    "order": "desc"
  }
}
```

### Error Response Envelope

```json
{
  "success": false,
  "error": {
    "type": "AccountNotFound",
    "message": "Account does not exist on the Stellar network"
  }
}
```

#### Error Response Example

```json
{
  "success": false,
  "error": {
    "type": "ValidationError",
    "message": "Invalid Stellar account ID. Must be a valid public key starting with 'G'."
  }
}
```

## Request Tracing with X-Request-ID

Chaque requête à StellarKit API reçoit un identifiant unique pour le traçage et le débogage.

### What is X-Request-ID?

L'en-tête `X-Request-ID` est un identifiant unique attaché à chaque requête API.

### How X-Request-ID Works

**Si vous envoyez un ID de requête personnalisé :** StellarKit API utilise la valeur `X-Request-ID` que vous fournissez dans votre requête et la renvoie dans l'en-tête de réponse.

**Si vous n'envoyez pas d'ID de requête :** StellarKit API génère automatiquement un UUID v4 et le renvoie dans l'en-tête de réponse.

### Sending a Custom Request ID

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -H "X-Request-ID: ma-requete-001"
```

### Reading the Generated or Echoed Request ID

Chaque réponse inclut l'en-tête `X-Request-ID`. Extrayez-le des en-têtes de réponse pour journaliser, tracer ou corréler avec d'autres systèmes.

### Practical Examples

#### Example 1: Send a Custom Request ID and Verify It

```bash
curl -X GET "http://localhost:3000/network-status" \
  -H "X-Request-ID: ma-verification-001"
```

#### Example 2: Extract Auto-Generated Request ID from Response

```bash
curl -X GET "http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" \
  -s -i | grep X-Request-ID
```

#### Example 3: Using X-Request-ID with JavaScript/Node.js

```javascript
const axios = require('axios');
const response = await axios.get(
  'http://localhost:3000/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
  { headers: { 'X-Request-ID': 'mon-tracage-' + Date.now() } }
);
console.log('Request ID:', response.headers['x-request-id']);
```

### Use Cases

| Cas d'utilisation | Exemple |
| ----------------- | ------- |
| **Traçage distribué** | Transmettez le même ID de requête à travers plusieurs microservices pour tracer une action utilisateur de bout en bout. |
| **Corrélation des logs** | Enregistrez l'ID de requête avec vos événements d'application. |
| **Débogage du support** | Quand un utilisateur signale un problème, demandez l'ID de requête de son client et cherchez dans les logs de l'API cet ID. |
| **Tableaux de bord de monitoring** | Agrégez les IDs de requête dans votre système de monitoring pour suivre la latence, les taux de succès et les patterns d'erreurs. |
| **Analyse de limitation de débit** | Utilisez les IDs de requête pour identifier quelles requêtes ont contribué à atteindre une limite de débit. |

### Best Practices

- **Journalisez toujours l'ID de requête** : Incluez le `X-Request-ID` de la réponse dans vos logs d'application.
- **Utilisez des IDs personnalisés significatifs** : Si vous envoyez un ID de requête personnalisé, utilisez un format qui a du sens dans votre contexte de journalisation.
- **Corrélez entre les services** : Dans une architecture de microservices, propagez le même `X-Request-ID` aux appels API en aval.
- **Attachez aux rapports d'erreurs** : Lors du signalement de bugs ou d'erreurs API, incluez toujours le `X-Request-ID`.

## Pagination Guide

Plusieurs endpoints de StellarKit API renvoient des listes d'enregistrements et supportent la pagination basée sur curseur.

### Query Parameters

| Paramètre | Type | Défaut | Description |
| :-------- | :--- | :----- | :---------- |
| `limit` | number | `10` | Le nombre maximum d'enregistrements à renvoyer dans une seule page (Max 200, sauf `/account/:id/timeline` qui a un max de 50). |
| `order` | string | `desc` | L'ordre de tri chronologique des enregistrements : `desc` (plus récents en premier) ou `asc` (plus anciens en premier). |
| `cursor` | string | — | Un pointeur vers un emplacement spécifique dans l'ensemble de données depuis lequel reprendre la récupération. |

### How Cursor-based Pagination Works

1. **Requête initiale** : Faites une requête à un endpoint paginé sans spécifier de `cursor`.
2. **Inspection des métadonnées** : La réponse réussie contient un objet `meta`. Si `nextCursor` a une valeur de chaîne (et `hasMore` est `true`), il y a plus de données disponibles.
3. **Requête suivante** : Pour récupérer la page suivante de résultats, incluez la valeur `nextCursor` comme paramètre de requête `cursor`.

### Step-by-Step Example

#### Step 1: Fetch the first page

```http
GET /transactions/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN?limit=2
```

#### Step 2: Fetch the next page using the cursor

```http
GET /transactions/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN?limit=2&cursor=51234566-002
```

### Paginated Endpoints

Les endpoints paginés suivants supportent la pagination basée sur curseur : `GET /transactions/:id`, `GET /transactions/:id/operations`, `GET /account/:id/payments`, `GET /account/:id/funded-accounts`, `GET /account/:id/timeline`, `GET /account/:id/transactions/search`, `GET /asset/:code/:issuer/holders`.

## Asset Format Reference

Stellar représente les actifs dans différents formats selon le contexte.

### Native XLM Representation

XLM se représente dans les réponses API comme `{ "asset_type": "native" }` et en format CODE:ISSUER comme `XLM:native`.

### Alphanum4 Format

Actifs avec des codes de 4 caractères ou moins. Format CODE:ISSUER : `USD:GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT`

### Alphanum12 Format

Actifs avec des codes de plus de 4 caractères (jusqu'à 12). Format CODE:ISSUER : `yXLM:GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE`

### Common Asset Examples

| Actif | Format CODE:ISSUER | Description |
| ----- | ------------------- | ----------- |
| **XLM (Natif)** | `XLM:native` | Actif natif de Stellar |
| **USDC (USD Coin)** | `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | Stablecoin émis par Circle |
| **yXLM (Yield XLM)** | `yXLM:GARDNV3Q7YGH5JEKUJE2QG7MEMBZA47GYUYFQ6EVJYY3YKGU6EBQABE` | Wrapper XLM à rendement |
| **EUR (Euro)** | `EUR:GBUQWP3BOUZX34ULNQG23RQ6F4BVWCIYU2IYLLU2DENJCAHE4WREQDFT` | Actif adossé au fiat |
| **BTC (Bitcoin)** | `BTC:GATEMHCCKCY67ZUCKTROYN24ZYT5GK4EQZ65JJLDHKHRUZI3EUEKMTCH` | Actif adossé au Bitcoin |

### Using Asset Formats in API Requests

Les endpoints DEX utilisent le format `CODE:ISSUER` comme paramètres de chemin. Les endpoints de recherche d'actifs utilisent les paramètres de chemin directement.

## Stellar Memo Types Reference

Les transactions Stellar peuvent inclure un champ de mémo optionnel pour aider à identifier et organiser les paiements.

### MEMO_NONE

Pas de mémo attaché à la transaction. Utilisez-le quand la transaction est auto-explicative.

### MEMO_TEXT

**Taille maximale :** 28 octets. Attachez du texte lisible qui décrit le but de la transaction.

### MEMO_ID

**Taille maximale :** Entier non signé de 64 bits. Attachez un identifiant numérique à une transaction.

### MEMO_HASH

**Taille maximale :** 32 octets (SHA-256). Attachez un hash cryptographique pour représenter un document, un contrat ou un engagement de données.

### MEMO_RETURN

**Taille maximale :** 32 octets. Utilisé par les destinataires pour renvoyer un paiement à l'expéditeur, généralement quand un paiement ne peut pas être traité.

### Choosing a Memo Type

| Scénario | Type recommandé | Raison |
| -------- | --------------- | ------ |
| Pas de référence nécessaire | MEMO_NONE | Le plus simple, sans surcharge |
| Référence de facture lisible | MEMO_TEXT | Facile à suivre |
| Lien vers un ID numérique en base de données | MEMO_ID | Efficace, recherches indexées |
| Preuve cryptographique de document | MEMO_HASH | Immuable, non répudiable |
| Flux de remboursement automatisé | MEMO_RETURN | Suit la transaction originale |

### Querying Transactions by Memo

Utilisez l'endpoint `GET /account/:id/transactions/search` pour rechercher des transactions par contenu de mémo.

## Example Responses

### Health

```json
{
  "success": true,
  "data": { "status": "ok", "service": "StellarKit API", "version": "1.0.0", "network": "testnet" }
}
```

### Network Status

```json
{
  "success": true,
  "data": {
    "network": "testnet",
    "latestLedger": { "sequence": 123456, "closedAt": "2024-07-01T12:00:00Z" },
    "fees": { "baseFeeInStroops": 100, "baseFeeInXLM": "0.0000100" },
    "protocol": { "version": 21 }
  }
}
```

### Fee Estimate

```json
{
  "success": true,
  "data": {
    "operationCount": 3,
    "perOperation": { "economy": { "stroops": 100 }, "standard": { "stroops": 200 }, "priority": { "stroops": 500 } },
    "totalFee": { "economy": { "stroops": 300 }, "standard": { "stroops": 600 }, "priority": { "stroops": 1500 } }
  }
}
```

### `GET /fee-estimate`

```bash
curl -X GET "http://localhost:3000/fee-estimate?operations=3&fresh=true"
```

### `GET /fee-estimate/surge-status`

```bash
curl -X GET "http://localhost:3000/fee-estimate/surge-status"
```

### `GET /fee-estimate/trends`

```bash
curl -X GET "http://localhost:3000/fee-estimate/trends"
```

## Understanding Stellar Fees

Les frais Stellar sont payés en tiny unités de XLM appelées stroops. Un XLM équivaut à 10 000 000 stroops, donc des frais de 100 stroops représentent 0,0000100 XLM. Quand le réseau a de la capacité de réserve, les transactions payant les frais de base suffisent généralement. Quand de nombreuses transactions se disputent l'espace du ledger, Stellar utilise des prix de pointe : les transactions offrant des frais plus élevés sont plus susceptibles d'être incluses en premier.

## Understanding XDR

XDR (External Data Representation) est le format de sérialisation binaire que Stellar utilise pour encoder les transactions, les opérations et les résultats sur le ledger.

### Where XDR Appears in API Responses

| Champ | Endpoint | Description |
| ----- | -------- | ----------- |
| `envelopeXdr` | `GET /transactions/:id`, `GET /account/:id/transactions/search` | L'enveloppe complète de la transaction signée. |
| `envelopeXdr` | `GET /stream/transactions/:id` (stream SSE) | Les mêmes données d'enveloppe, renvoyées via le formateur de transactions de streaming. |
| `resultXdr` | `GET /stream/transactions/:id` (stream SSE) | Le résultat de la transaction tel qu'enregistré par le ledger. |
| `resultMetaXdr` | `GET /stream/transactions/:id` (stream SSE) | Changements d'entrées de ledger produits par la transaction. |

### When You Need to Decode XDR

XDR devient pertinent lorsque vous avez besoin : d'inspecter les opérations brutes, de déboguer les transactions échouées, d'auditer les changements d'état du ledger, ou de re-signer ou resoumettre.

### Decoding XDR

Utilisez l'endpoint `POST /utils/decode-xdr` pour convertir toute enveloppe de transaction encodée en Base64 en un objet JSON lisible.

## TypeScript Support

Ce dépôt publie des déclarations de types dans `types/index.d.ts`. Utilisez ces types pour rendre votre intégration client type-safe.

### Example

```typescript
import type { AccountResponse, ApiError } from "stellarkit-api";

async function loadAccount(accountId: string) {
  const response = await fetch(`http://localhost:3000/account/${accountId}`);
  const payload = await response.json();
  if (!response.ok) {
    const error = payload as ApiError;
    throw new Error(error.error.message);
  }
  return payload as AccountResponse;
}
```

## Development

### Run tests

```bash
npm test
```

### Lint

```bash
npm run lint
npm run lint:fix
```

### Seed testnet data

```bash
npm run seed
```

## Contributing

Les contributions sont les bienvenues ! Consultez `CONTRIBUTING.md` pour les lignes directrices sur les pull requests, le signalement de problèmes et le style de code.

## License

Ce projet est sous licence MIT.

### `GET /account/:id`

Renvoie les détails complets du compte pour une clé publique Stellar.

### `GET /account/:id/pool-positions`

Renvoie toutes les positions dans les pools de liquidité pour un compte avec les valeurs de parts calculées et les réserves équivalentes.

### `GET /account/:id/transactions/search`

Recherche l'historique des transactions pour un compte Stellar et filtre les résultats par contenu de mémo.

| Paramètre | Type | Requis | Description |
|-----------|------|--------|-------------|
| `memo` | string | Oui | Valeur de mémo à rechercher |
| `memo_type` | string | Non | Filtrer par type de mémo : `text`, `id`, `hash`, `return` |
| `limit` | number | Non | Nombre de résultats (défaut : 10, max : 200) |
| `cursor` | string | Non | Curseur de pagination de réponse précédente |
| `order` | string | Non | Ordre de tri : `asc` ou `desc` (défaut : `desc`) |

### `GET /transactions/:id`

Renvoie l'historique des transactions paginé pour un compte.

| Param | Type | Défaut | Description |
|-------|------|--------|-------------|
| `limit` | number | `10` | Nombre de résultats (max 200) |
| `order` | string | `desc` | `asc` ou `desc` |
| `cursor` | string | — | Curseur de pagination de réponse précédente |

### `GET /transactions/:id/operations`

Renvoie l'historique des opérations paginé pour un compte. Mêmes paramètres de requête que ci-dessus.

### `GET /asset/:code/:issuer`

Renvoie les métadonnées et statistiques pour un actif Stellar spécifique.

### `GET /dex/spread/:sellAsset/:buyAsset`

Calcule l'écart bid-ask pour une paire de trading sur le DEX Stellar.

**Format d'actif** : `CODE:ISSUER` (par ex., `XLM:native`, `USDC:GA5Z...`)

### `GET /asset/:code/:issuer/holders`

Renvoie les comptes paginés détenant une ligne de confiance pour un actif Stellar spécifique.

| Param | Type | Défaut | Description |
|-------|------|--------|-------------|
| `limit` | number | `10` | Nombre de détenteurs (max 200) |
| `order` | string | `desc` | `asc` ou `desc` |
| `cursor` | string | — | Curseur de pagination de réponse précédente |

### `GET /asset/search?code=:code`

Recherche tous les actifs avec un code donné parmi tous les émetteurs.

## 📡 Streaming & WebSockets

### `WS /stream/ledgers`

Établit une connexion WebSocket en direct et en temps réel pour diffuser les mises à jour du ledger Stellar.

#### Message Format

Chaque mise à jour du ledger est diffusée comme un objet JSON contenant :

```json
{
  "sequence": 51234567,
  "closedAt": "2026-05-26T20:15:00Z",
  "baseFee": 100,
  "transactionCount": 54
}
```

#### CLI Example (wscat)

```bash
wscat -c ws://localhost:3000/stream/ledgers
```

#### Browser WebSocket API Example

```javascript
const ws = new WebSocket("ws://localhost:3000/stream/ledgers");
ws.onmessage = (event) => {
  const ledger = JSON.parse(event.data);
  console.log("Nouveau ledger fermé :", ledger);
};
```

#### Node.js Example

```javascript
const WebSocket = require("ws");
const ws = new WebSocket("ws://localhost:3000/stream/ledgers");
ws.on("message", (data) => {
  const ledger = JSON.parse(data.toString());
  console.log("Nouveau ledger :", ledger);
});
```

## Development

Pour créer un compte testnet Stellar financé pour le développement/test local, exécutez :

```bash
npm run seed
```

## 🧪 Running Tests

```bash
npm test
```

Les tests utilisent [Jest](https://jestjs.io/) + [Supertest](https://github.com/ladjs/supertest). Le rapport de couverture est généré dans `coverage/`.

## 🤝 Contributing

Les contributions sont très bienvenues ! Ce projet participe au **[Programme Stellar Wave sur Drips](https://www.drips.network/wave/stellar)** — vous pouvez gagner des récompenses en résolvant des issues ouverts.

**Pour contribuer :**

1. Forkez le dépôt
2. Créez une branche de fonctionnalité : `git checkout -b feat/votre-fonctionnalite`
3. Effectuez vos commits : `git commit -m "feat: ajouter votre fonctionnalité"`
4. Poussez et ouvrez une Pull Request

## 👥 Community

- [Contributors](CONTRIBUTORS.md) — Voir tous ceux qui ont contribué à StellarKit API
- [Code of Conduct](CODE_OF_CONDUCT.md) — Nos standards communautaires

## 📁 Project Structure

```
stellarkit-api/
├── docs/
├── examples/
├── src/
│   ├── config/
│   ├── middleware/
│   ├── routes/
│   ├── services/
│   ├── utils/
│   ├── index.js
│   └── websocket.js
├── tests/
├── .env.example
├── package.json
└── README.md
```

## Understanding the Stellar DEX

Le réseau Stellar inclut un exchange décentralisé (DEX) intégré qui permet à quiconque d'échanger des actifs directement sur le ledger.

### Offers, Bids, and Asks

Le trading sur le DEX Stellar fonctionne via des **offres** — des ordres sur le ledger qui disent « Je vais vendre X montant de l'actif A pour Y montant de l'actif B. »

- **Bids** — ordres d'achat. Les meilleurs bids sont les prix les plus élevés qu'un acheteur est prêt à payer.
- **Asks** — ordres de vente. Les meilleurs asks sont les prix les plus bas qu'un vendeur acceptera.

### Trading Pairs

Une paire de trading sur le DEX Stellar est simplement deux actifs quelconques. Il n'y a pas de processus de référencement central — si deux comptes créent des offres correspondantes pour toute paire d'actifs, un marché existe.

### Path Payments

Un **paiement de chemin** est une opération Stellar spéciale qui vous permet d'envoyer un actif pendant que le destinataire reçoit un actif différent. Stellar trouve automatiquement un itinéraire de conversion via un ou plusieurs actifs intermédiaires sur le DEX, exécutant les transactions de manière atomique dans une seule transaction.

### DEX Endpoints

| Endpoint | Description |
| -------- | ----------- |
| `GET /dex/spread/:sellAsset/:buyAsset` | Récupère le carnet d'ordres en direct pour une paire de trading et renvoie le meilleur bid, meilleur ask, écart, prix médian et profondeur du carnet d'ordres. |
| `GET /dex/arbitrage/:assetCode/:assetIssuer` | Utilise la recherche de chemin à réception stricte de Horizon pour vérifier si un chemin circulaire existe depuis un actif vers lui-même. |

## 🗺 Roadmap

Voir [ROADMAP.md](ROADMAP.md) pour la direction planifiée du projet.

## 🌐 Stellar Resources

- [Portail des Développeurs Stellar](https://developers.stellar.org)
- [SDK Stellar pour JavaScript](https://github.com/stellar/js-stellar-sdk)
- [Référence de l'API Horizon](https://developers.stellar.org/api/horizon)
- [Discord Stellar](https://discord.gg/stellardev)
- [Programme Stellar Wave](https://www.drips.network/wave/stellar)

## 📄 License

[MIT](LICENSE)

## Rate Limiting

StellarKit API applique des limites de requêtes pour protéger le service et fournir un accès équitable à tous les clients. Par défaut, l'API applique la limite suivante par adresse IP d'origine :

- **Défaut :** 100 requêtes par 15 minutes (par IP)

Quand les requêtes sont servies, l'API inclut les en-têtes de réponse suivants :

- `RateLimit-Limit` : Le nombre maximum de requêtes autorisées dans la fenêtre actuelle.
- `RateLimit-Remaining` : Combien de requêtes restent dans la fenêtre actuelle.
- `RateLimit-Reset` : Horodatage d'époque UNIX (secondes) quand la fenêtre actuelle se réinitialise.

### Local setup diagnostics

Exécutez `npm run doctor` pour diagnostiquer les problèmes de configuration locale.

### Compose a muxed address

Utilisez le SDK Stellar pour composer une adresse muxée (M-address) depuis une clé publique G-address et un ID de compte numérique.

### Security contact

Consultez `.well-known/security.txt` si `SECURITY_CONTACT` est configuré dans l'environnement, ou contactez l'équipe via les canaux de la communauté Stellar.

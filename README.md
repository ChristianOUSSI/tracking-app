# Tracking App | Suivi de colis

Socle d'application de suivi de colis : API Node.js/Express + frontend React (Vite).

## Architecture

```
tracking-app/
├── backend/            # API Express (ESM)
│   ├── src/
│   │   ├── models/     # Shipment, TrackingEvent
│   │   ├── carriers/   # Adaptateurs transporteurs (pattern extensible)
│   │   ├── routes/     # GET /api/track/:number, GET /api/carriers
│   │   └── data/       # Store en mémoire avec données de démo
│   ├── Dockerfile      # Image optimisée pour Railway
│   └── railway.json    # Config de déploiement Railway
├── frontend/           # React + Vite + React Router
│   └── src/
│       ├── pages/      # HomePage (recherche), ResultsPage (timeline)
│       └── components/ # Timeline (stepper vertical)
└── docker-compose.yml  # Environnement local complet
```

## Démarrage rapide (local)

### Option A : sans Docker

```bash
# Terminal 1 : backend (port 3001)
cd backend && npm install && npm run dev

# Terminal 2 : frontend (port 5173, proxy /api vers le backend)
cd frontend && npm install && npm run dev
```

### Option B : avec Docker

```bash
docker compose up --build
```

Ouvrir http://localhost:5173 puis tester les exemples :
`DEMO123456789` (avion), `DEMOSEA23456789` (bateau),
`DEMORAIL3456789` (train) et `DEMO987654321` (route, livré).
La section « parcours de démonstration » de l’accueil peut afficher ces trajets
ensemble sur le globe ou la carte. Les événements et dates sont simulés ; ils ne
proviennent pas des opérateurs et ne représentent pas des envois réels.

## Espace de suivi client

La page `/account` permet d’enregistrer plusieurs numéros, de les nommer,
rechercher et filtrer les colis enregistrés, puis de rafraîchir leur statut.
Chaque colis peut être actualisé individuellement ou l’ensemble du carnet
peut être vérifié en une seule action.
Lorsque les critères de recherche masquent tous les colis, le carnet propose
une réinitialisation directe des filtres.
Ses indicateurs distinguent les colis en cours, livrés et ceux dont le suivi
nécessite une vérification. Les colis épinglés restent en tête de liste et leur
état est conservé dans les sauvegardes.
Le sélecteur de langue français/anglais et la préférence de notifications
navigateur sont également disponibles. Les tests du stockage client se lancent
avec `cd frontend && npm test`.

Sans compte, les suivis restent dans le stockage local du navigateur. Les clients
peuvent aussi créer un compte Supabase Auth pour synchroniser leur carnet et leurs
préférences entre appareils. Les données serveur sont protégées par les règles
RLS du schéma `supabase/schema.sql`. Les notifications sont émises uniquement
dans le navigateur lorsqu’un utilisateur actualise ses suivis ; aucun e-mail ou
SMS n’est envoyé.

## Administration locale

Le panneau privé est disponible sur `/admin`. Il présente les indicateurs et le
journal d’activité, permet d’activer ou de désactiver les connecteurs existants,
de modifier les statuts des colis de démonstration et de gérer les comptes,
leurs rôles et leurs mots de passe. Les rôles `admin`, `operator` et `viewer`
ont des autorisations distinctes vérifiées par l’API.

Les administrateurs peuvent aussi régler les notifications navigateur,
l’ancienneté maximale d’un événement avant de le signaler comme ancien, et
jusqu’à huit réponses rapides pour l’assistance. La source et la date de
livraison estimée peuvent être renseignées dans l’éditeur d’un colis ; la date
est une information saisie par l’équipe et non une prédiction du transporteur.
Les alertes restent opt-in côté client et ne sont envoyées que lors d’une
actualisation dans un onglet ouvert. L’API expose ces réglages au client via
`GET /api/config` et les modifications admin via `GET/PATCH /api/admin/settings`.
Le carnet client permet de filtrer par transporteur et d’archiver/restaurer
chaque colis sans le supprimer.

Pour un premier démarrage local, copier `backend/.env.example` vers
`backend/.env.local`, remplacer `ADMIN_PASSWORD` par un mot de passe unique
d’au moins 16 caractères, puis lancer l’API :

```powershell
Copy-Item backend\.env.example backend\.env.local
npm.cmd --prefix backend run dev
```

Le fichier `.env.local` est ignoré par Git. Ne pas le partager. L’API charge
automatiquement ses paramètres au démarrage ; utilisez le mot de passe défini
dans ce fichier pour vous connecter à `/admin`.

Le compte bootstrap n’est créé que si aucun compte n’est encore enregistré.
En local, les utilisateurs et l’état admin sont conservés dans
`backend/data/admin-state.json`. En production Vercel, l’état partagé, les
comptes administratifs et les données d’audit sont conservés dans la ligne
`atlas_admin_state` de Supabase ; les sessions admin sont signées avec
`ADMIN_SESSION_SECRET`, elles ne dépendent donc pas de la mémoire d’une fonction.
Ne versionner aucun secret. En production, servir l’application sous HTTPS et
configurer `ADMIN_ALLOWED_ORIGINS` avec l’origine exacte du site.

Avec Docker Compose, fournir les mêmes variables à l’environnement hôte avant
`docker compose up --build`. Le volume `backend-data` conserve l’état admin.
Les sessions sont en mémoire et expirent après 30 minutes ou au redémarrage.
Le stockage JSON est destiné à une instance locale unique, pas à plusieurs
instances backend concurrentes.

Les modifications d’état admin et les changements de statut de démonstration
sont persistés dans Supabase lors du déploiement Vercel. Le registre de suivi
reste limité aux connecteurs réellement intégrés : afficher un logo ne signifie
pas qu’un service de suivi transporteur est connecté.

Le seul adaptateur de suivi fourni est celui de démonstration. Le catalogue
visuel présente les marques internationales prises en charge par l’interface,
mais leur logo ne signifie pas que leurs événements sont connectés. L’API
réelle de chaque transporteur nécessite des accès et une intégration serveur
propres à ce fournisseur. Aucune clé secrète ne doit être placée dans le
frontend. Le statut affiché est aligné sur l’événement horodaté le plus récent ;
les changements de statut admin ajoutent un nouvel événement au parcours.
Les logos transporteurs affichés dans le carnet, la fiche de suivi et l’admin
sont fournis comme fichiers locaux sous `frontend/public/carriers`. Les sources
et informations d’attribution sont recensées dans
[`frontend/public/carriers/ATTRIBUTION.txt`](frontend/public/carriers/ATTRIBUTION.txt).

La fiche de suivi propose aussi une progression en quatre étapes, la copie du
numéro ou du lien, le partage natif quand le navigateur le permet et une version
adaptée à l’impression. Le carnet client exporte une sauvegarde JSON versionnée
qui conserve notamment le mode de transport connu ; son import fusionne les colis
existants et valide le fichier avant toute écriture.
Chaque ligne du carnet permet aussi de copier directement le numéro de suivi.

Le carnet peut aussi exporter un rapport CSV UTF-8 adapté aux tableurs et
effacer les suivis locaux après confirmation. Le rapport protège les cellules
CSV et neutralise les préfixes interprétés comme des formules. Il comprend le mode
de transport et localise les noms de pays selon la langue choisie lorsque les
données locales le permettent.

La page d’accueil conserve séparément jusqu’à huit numéros consultés avec succès
dans l’historique local du navigateur. Les entrées peuvent être supprimées
individuellement ou effacées après confirmation. Cet historique est distinct du
carnet des colis enregistrés et n’est pas inclus dans la sauvegarde JSON.

L’espace client peut actualiser automatiquement les colis toutes les 5, 15 ou
30 minutes si l’utilisateur l’active. L’option est désactivée par défaut, ne
fonctionne que tant que l’onglet Atlas reste ouvert et visible, et ses requêtes
sont ignorées si une actualisation est déjà en cours. Les anciens réglages sont
compatibles et gardent l’actualisation automatique désactivée.

Les étapes du suivi sont triées par leur horodatage réel, même si un connecteur
les renvoie dans un autre ordre. Chaque colis du carnet présente aussi le dernier
scan connu, son lieu et son heure locale lorsque ces données sont disponibles,
ainsi que la dernière vérification réussie par Atlas.

Le globe animé de la fiche de suivi place les repères de départ et d’arrivée
selon les coordonnées fournies par le transporteur, ou selon une position de
ville connue. À défaut, il utilise un repère indicatif du pays issu des données
publiques Natural Earth ; cette approximation est signalée dans l’interface.
Le globe se manipule à la souris ou au toucher, possède des commandes de
rotation et pause, et respecte la préférence de réduction des mouvements.
Les positions indicatives des pays sont fournies par les points de label
Natural Earth, jeu de données public domaine public :
[Natural Earth, Admin 0 Countries](https://github.com/nvkelso/natural-earth-vector).

## Carte, documents et assistance

La fiche de suivi peut afficher le globe animé ou une carte zoomable avec
imagerie satellite Esri World Imagery, sans clé cartographique. L’attribution
Esri reste visible conformément aux conditions du fournisseur. Des styles
Mapbox et Google Maps sont proposés lorsqu’une clé publique correspondante est
configurée. Restreindre ces clés aux domaines autorisés dans les consoles des
fournisseurs. L’administrateur peut déplacer le repère approximatif d’un colis
depuis son éditeur globe/carte.

L’administrateur peut joindre un PDF, JPEG, PNG ou WebP de 10 Mo maximum à un
colis. En production, l’envoi passe par une URL signée Supabase Storage et les
octets sont vérifiés côté serveur. Les fichiers restent privés jusqu’à leur
publication explicite ; les liens de lecture sont signés et temporaires.
L’installation locale sans Supabase utilise le stockage disque du backend.

Chaque fiche de suivi propose aussi un chat associé à son numéro. Le client
reçoit un jeton d’accès aléatoire privé, conservé dans la session de l’onglet ;
le serveur n’enregistre que son empreinte. Les opérateurs et administrateurs
connectés peuvent consulter et répondre aux conversations dans `/admin`.
Les messages et conversations sont conservés dans le fichier d’état admin.
Cette solution convient à une instance locale unique, sans synchronisation
entre appareils ni fournisseur de chat externe.

## Déploiement Vercel et Supabase

Importer le dépôt dans Vercel depuis la racine. Le fichier `vercel.json` construit
le frontend et expose l’API serverless sous `/api`. Créer un projet Supabase,
exécuter `supabase/schema.sql` dans l’éditeur SQL, puis définir ces variables
dans les réglages Vercel :

| Variable | Emplacement | Usage |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Build | URL du projet, publique |
| `VITE_SUPABASE_ANON_KEY` | Build | Clé publique soumise aux règles RLS |
| `VITE_SITE_URL` | Build, recommandé | Domaine de production HTTPS pour les URL canoniques et le sitemap |
| `SUPABASE_URL` | Runtime | URL du projet côté API |
| `SUPABASE_SERVICE_ROLE_KEY` | Runtime uniquement | Accès serveur privé, ne jamais exposer au navigateur |
| `TRACKING_QUOTAS_ENABLED` | Runtime, facultatif | Active le quota mensuel par compte vérifié après application du schéma Supabase |
| `TRACKING_FREE_MONTHLY_LIMIT` | Runtime, facultatif | Nombre de numéros distincts suivis gratuitement par compte et par mois UTC (3 par défaut) |
| `ADMIN_USERNAME` | Runtime | Identifiant du compte admin bootstrap |
| `ADMIN_PASSWORD` | Runtime | Mot de passe bootstrap d’au moins 16 caractères |
| `ADMIN_SESSION_SECRET` | Runtime | Secret aléatoire long pour signer les sessions |
| `ADMIN_ALLOWED_ORIGINS` | Runtime | Origine HTTPS exacte du site Vercel |
| `VITE_MAPBOX_TOKEN` | Build, facultatif | Active les fonds Mapbox dans le sélecteur |
| `VITE_GOOGLE_MAPS_API_KEY` | Build, facultatif | Active les fonds Google Maps |

`ADMIN_USERNAME` et `ADMIN_PASSWORD` ne sont utilisés qu’à la première
initialisation d’un état admin vide. Les paramètres d’URL de redirection
autorisé de Supabase Auth doivent inclure le domaine de production et les
domaines Preview voulus. Après configuration, redéployer pour intégrer les
variables `VITE_` au frontend. Ne jamais utiliser la clé `service_role` dans
une variable `VITE_`. Les seuls numéros qui produisent actuellement un historique de suivi
dans Atlas sont ceux pris en charge par un adaptateur activé. Les autres numéros
peuvent être saisis, mais leurs événements exigent un accès de suivi auprès du
transporteur correspondant ; un logo de transporteur n’active pas cet accès.

Pour activer le quota gratuit côté serveur sur un projet Supabase existant,
appliquer `supabase/migrations/20270102000000_customer_tracking_quota.sql`;
sur un nouveau projet, le schéma principal contient aussi ces objets. Configurer
les clés Supabase au build et au runtime, puis définir
`TRACKING_QUOTAS_ENABLED=true`. Le quota compte un numéro distinct par compte
et par mois UTC ; une nouvelle actualisation du même numéro ne le consomme pas.
La limite est de trois par défaut et peut être réglée par variable
`TRACKING_FREE_MONTHLY_LIMIT`. Le quota ne s’active pas sans Supabase et une
adresse e-mail client confirmée.

Le guide `/guide-suivi-colis` et sa version anglaise sont les pages publiques
référencées dans le sitemap produit au build. Elles fournissent un contenu
statique bilingue, des liens `hreflang`, canoniques, données structurées et un
extrait de lien que les éditeurs peuvent reprendre. Définir `VITE_SITE_URL` avec
le domaine HTTPS canonique du site ; Vercel `VERCEL_PROJECT_PRODUCTION_URL` est
utilisé si cette variable n’est pas définie. Les espaces client, admin,
connexion et les pages contenant un numéro de suivi sont marqués `noindex`.
Les consignes d’indexation sont dans `frontend/public/robots.txt`.

Les backlinks entrants doivent être publiés par des sites tiers avec leur
autorisation. Le code du site ne peut pas les créer légitimement ; l’extrait de
lien du guide facilite une démarche éditoriale auprès de partenaires pertinents,
mais ne publie aucun backlink à leur place.

## API

| Méthode | Route                | Description                                  |
| ------- | -------------------- | -------------------------------------------- |
| GET     | `/api/track/:number` | Suivi d'un colis (shipment + événements)     |
| GET     | `/api/demo/shipments` | Parcours publics de démonstration multimodaux |
| GET     | `/api/carriers`      | Liste des transporteurs intégrés             |
| POST    | `/api/support/conversations` | Ouvrir une conversation privée liée au colis |
| GET     | `/api/support/conversations/:id` | Lire la conversation avec son jeton privé |
| POST    | `/api/support/conversations/:id/messages` | Envoyer un message avec son jeton privé |
| GET     | `/health`            | Healthcheck (utilisé par Railway)            |

Les routes admin sont protégées par une session cookie HTTP-only, une vérification
CSRF sur les modifications et des contrôles de rôle côté serveur. Elles incluent
`/api/admin/status`, `/login`, `/session`, `/logout`, `/overview`, `/users`,
`/carriers/:code`, `/shipments/:number`, `/shipments/:number/attachments`,
`/attachments/:id`, `/conversations`, `/conversations/:id` et `/audit`.
Les tests backend se lancent avec
`cd backend && npm test`.

Réponse de `/api/track/:number` :

```json
{
  "carrier": { "code": "demo", "name": "Demo Carrier" },
  "shipment": {
    "trackingNumber": "DEMO123456789",
    "carrier": "demo",
    "currentStatus": "IN_TRANSIT",
    "transportMode": "air",
    "origin": { "city": "Paris", "country": "FR" },
    "destination": { "city": "Cotonou", "country": "BJ" },
    "currentPosition": {
      "city": "Dakar",
      "country": "SN",
      "latitude": 14.7167,
      "longitude": -17.4677,
      "precision": "approximate"
    }
  },
  "trackingMeta": {
    "source": "Démonstration Atlas",
    "sourceType": "demo",
    "verifiedAt": "2027-01-02T03:00:00.000Z",
    "estimatedDelivery": null,
    "freshnessThresholdHours": 72,
    "alertsEnabled": true
  },
  "events": [
    {
      "shipmentId": "DEMO123456789",
      "timestamp": "2026-12-29T03:00:00.000Z",
      "location": { "city": "Paris", "country": "FR" },
      "statusDescription": "Colis pris en charge par le transporteur",
      "statusDescriptionEn": "Parcel accepted by the carrier",
      "status": "INFO_RECEIVED"
    },
    {
      "shipmentId": "DEMO123456789",
      "timestamp": "2026-12-31T21:00:00.000Z",
      "location": { "city": "Roissy CDG", "country": "FR" },
      "statusDescription": "Départ du centre de tri international",
      "statusDescriptionEn": "Departed the international sorting center",
      "status": "IN_TRANSIT"
    },
    {
      "shipmentId": "DEMO123456789",
      "timestamp": "2027-01-01T22:00:00.000Z",
      "location": {
        "city": "Dakar",
        "country": "SN",
        "latitude": 14.7167,
        "longitude": -17.4677,
        "precision": "approximate"
      },
      "statusDescription": "Transit au centre de correspondance régional",
      "statusDescriptionEn": "Transferred at the regional hub",
      "status": "IN_TRANSIT"
    }
  ],
  "attachments": []
}
```

Les horaires de cet exemple sont illustratifs. Les dates des événements de
démonstration sont générées relativement au démarrage du backend ; l’heure de
vérification Atlas est renvoyée séparément de la date du dernier scan.

## Intégrer un nouveau transporteur

1. Créer une classe qui étend `CarrierAdapter` (`backend/src/carriers/CarrierAdapter.js`) :
   implémenter `code`, `name`, `matches(trackingNumber)` (détection du format) et
   `track(trackingNumber)` (appel API + normalisation en `{ shipment, events }`).
2. L'enregistrer dans `backend/src/carriers/registry.js`.

## Déploiement sur Railway

1. Créer un service Railway pointant sur le dossier `backend/` (Root Directory).
2. Railway détecte le `Dockerfile` automatiquement (`railway.json` fournit
   le healthcheck `/health` et la politique de redémarrage).
3. Définir `CORS_ORIGIN` avec l'URL du frontend en production.
4. Déployer le frontend (Vercel, Netlify, Railway static) avec
   `VITE_API_URL` pointant vers l'URL du backend.

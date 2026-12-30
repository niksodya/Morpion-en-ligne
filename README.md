# Morpion en ligne

**Morpion en ligne** est un jeu de stratégie multijoueur en temps réel,
accessible directement depuis le navigateur, sur mobile comme sur
ordinateur. Deux joueurs s'affrontent sur un **plateau sans limites** :
le premier qui aligne **5 symboles** — horizontalement, verticalement ou
en diagonale — remporte la manche.

Le plateau se déplace librement par glissement et se zoome à volonté, ce
qui laisse chaque partie se développer sans contrainte d'espace. Les
manches s'enchaînent en revanche, avec un score suivi en continu.

## Fonctionnalités

- **Comptes joueurs** — inscription avec un nom unique et un mot de
  passe, session persistante dans le navigateur. Les mots de passe sont
  hachés (scrypt avec sel aléatoire) et ne sont jamais stockés en clair.
- **Lobby** — liste des joueurs inscrits avec leur statut en temps réel :
  en ligne, en partie ou hors ligne, accompagnée de leur bilan de
  victoires et de défaites.
- **Défis en un clic** — un joueur en ligne peut être défié directement
  depuis le lobby ; l'invitation, valable 60 secondes, peut être acceptée
  ou refusée, et la partie démarre immédiatement.
- **Classement** — victoires, défaites et parties jouées pour chaque
  joueur, avec mise en avant des trois premiers.
- **Historique** — les dernières manches de chaque joueur, avec
  l'adversaire, le résultat et la date.
- **Parties privées par code** — une partie peut aussi être créée avec un
  code d'invitation de 6 caractères, rejoignable avec ou sans compte.
  Les visiteurs supplémentaires assistent à la partie en spectateurs, et
  un joueur déconnecté peut reprendre sa place avec son nom et le code.
- **Chat en partie** — messagerie intégrée entre les deux joueurs, avec
  messages rapides prédéfinis.
- **Chronomètres** — temps écoulé de la manche affiché en direct, et
  limite de 60 secondes par coup, avec coup automatique à l'expiration.
- **Revanche et abandon** — enchaînement des manches sans quitter la
  partie, score conservé, abandon compté comme défaite.

## Stack technique

- **Node.js** (version 18 ou supérieure) — un seul serveur assure à la
  fois la diffusion du site et la logique de jeu.
- **WebSocket** (bibliothèque `ws`) — communication en temps réel entre
  les joueurs : coups, lobby, défis, chat et chronomètres.
- **Supabase** (PostgreSQL) — persistance durable des comptes, des
  sessions, du classement et de l'historique lorsque les variables
  d'environnement correspondantes sont définies ; à défaut, les données
  sont conservées dans un fichier JSON local.
- **HTML, CSS et JavaScript** natifs côté client, sans framework, avec
  une interface pensée d'abord pour le mobile.

## Lancement local

Prérequis : Node.js 18 ou supérieur.

```bash
npm install
npm start
```

Le jeu est ensuite accessible à l'adresse `http://localhost:3000`.

## Structure du projet

- `server.js` — serveur Node.js et WebSocket (comptes, lobby, parties)
- `public/` — interface du jeu (`index.html`, `style.css`, `app.js`)
- `supabase-schema.sql` — schéma des tables Supabase
- `render.yaml` — configuration de déploiement
- `package.json` — métadonnées et dépendance unique (`ws`)

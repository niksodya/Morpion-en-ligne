# Morpion en ligne — pack de déploiement gratuit

Jeu de **5 alignés** sur plateau sans limites, avec **comptes joueurs**,
**lobby** (en ligne / en partie / hors ligne), **défis en un clic**,
**classement**, **historique**, parties privées par code (invités sans
compte acceptés), chat en partie, chronomètre de partie et 60 secondes
par coup (coup automatique à zéro), revanche, abandon, spectateurs.
Pas de championnats : on monte, on joue.

## Architecture (le plus simple et gratuit)

Un seul serveur Node.js + WebSocket sert à la fois le site et le temps réel.
**Un seul hébergement gratuit suffit : Render.** Aucun service externe
obligatoire. Les comptes, le classement et l'historique sont stockés soit
dans **Supabase gratuit** (si les variables d'environnement sont définies,
voir plus bas — recommandé, durable), soit dans un fichier `data/db.json`
sur le disque du serveur (mode local / sans Supabase). Mots de passe hachés
avec scrypt + sel, jamais en clair ; sessions par jeton haché.

> ⚠️ **Limites du gratuit, à connaître :**
> - Sur Render gratuit, le serveur s'endort après ~15 minutes sans visite.
>   Le premier joueur attend alors ~30–60 secondes le réveil.
> - **Sans Supabase, le disque de Render gratuit est éphémère** : à chaque
>   redéploiement (chaque `git push`) ou redémarrage, `data/db.json` est
>   effacé → comptes/classement/historique repartent à zéro.
> - **Avec Supabase branché (gratuit, ci-dessous), les comptes survivent**
>   aux redéploiements. Les parties en cours restent perdues au
>   redémarrage (état en mémoire), c'est normal.

## Tester en local (sur ton PC)

Prérequis : Node.js 18+ installé (https://nodejs.org).

```bash
cd morpion-deploy
npm install
npm start
```

Ouvre http://localhost:3000 dans deux navigateurs (ou un navigateur + une
fenêtre privée). Crée un compte dans chacun : tu verras l'autre joueur
« en ligne » dans le lobby, clique **Défier**, l'autre accepte, la partie
commence sans code. Double-clic / double-tap sur une case pour jouer.
En local, les comptes restent dans `data/db.json` entre les redémarrages.

## Mettre en ligne gratuitement (Render) — étapes exactes

1. **GitHub** : crée un compte gratuit sur https://github.com si tu n'en as
   pas, puis crée un dépôt (repository) public nommé `morpion-en-ligne`.
2. **Envoie le code** dans ce dépôt. Depuis le dossier `morpion-deploy` :
   ```bash
   git init
   git add .
   git commit -m "Morpion en ligne"
   git branch -M main
   git remote add origin https://github.com/TON-NOM/morpion-en-ligne.git
   git push -u origin main
   ```
   (Remplace `TON-NOM` par ton nom d'utilisateur GitHub.)
3. **Render** : crée un compte gratuit sur https://render.com
   (« Get Started », connexion avec GitHub recommandée).
4. Dans Render : **New + → Web Service**, choisis le dépôt `morpion-en-ligne`.
5. Réglages :
   - **Name** : `morpion-en-ligne` (ce sera ton lien : `https://morpion-en-ligne.onrender.com`)
   - **Runtime** : Node
   - **Build Command** : `npm install`
   - **Start Command** : `npm start`
   - **Instance Type** : **Free**
   - Aucune variable d'environnement obligatoire (le serveur lit `PORT`
     automatiquement, Render le fournit).
6. Clique **Create Web Service** et attends la fin du déploiement
   (quelques minutes). Ton jeu est en ligne à l'adresse affichée.
7. Partage ce lien : tout le monde peut créer un compte, voir les joueurs
   en ligne et les défier, ou jouer en invité avec un code.

À chaque `git push`, Render redéploie automatiquement la nouvelle version
(avec l'effacement des comptes décrit plus haut, tant que Supabase n'est
pas branché).

## Garder les comptes durablement : Supabase gratuit (déjà branché dans le code)

Le serveur sait déjà utiliser Supabase : dès que les variables
`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont présentes, comptes,
sessions, classement et historique vont dans Supabase ; sinon il retombe
sur le fichier JSON local. Aucune modification de code à faire, juste :

1. **Crée le projet** : compte gratuit sur https://supabase.com →
   **New project** (nom : `morpion`, mot de passe de base de données à
   conserver, région la plus proche, plan **Free**). Attends ~2 minutes
   que le projet soit prêt.
2. **Crée les tables** : dans le menu **SQL Editor** → **New query**,
   colle tout le contenu du fichier **`supabase-schema.sql`** de ce pack,
   puis **Run**. Tu dois voir « Success ».
3. **Copie les clés** : **Project Settings → API** (ou **Data API**) :
   - **Project URL** : `https://xxxx.supabase.co`
   - **service_role key** : la clé secrète (pas la clé `anon`).
     ⚠️ Ne la mets jamais dans le code ni sur GitHub, seulement dans Render.
4. **Dans Render** : ton service → **Environment** → **Add Environment
   Variable**, ajoute les deux, exactement avec ces noms :
   - `SUPABASE_URL` = l'URL du projet
   - `SUPABASE_SERVICE_ROLE_KEY` = la clé service_role
   Puis **Save Changes** : Render redéploie automatiquement.
5. **Vérifie** : ouvre `https://TON-LIEN.onrender.com/health` →
   doit afficher **`ok supabase`**. Crée un compte, redéploie ou attends
   un redémarrage, reconnecte-toi : le compte doit toujours exister.

En local aussi tu peux tester Supabase :
`SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm start`
(sans ces variables, mode JSON local, parfait pour tester).

Si Supabase est mal configuré, le serveur démarre quand même, signale
l'erreur dans les logs Render, `/health` affiche `ok supabase-error`, et
le mode invité par code continue de fonctionner.

Note : un projet Supabase gratuit se met en pause après ~1 semaine sans
activité ; un clic **Restore** dans le tableau de bord le réveille.
Limites du gratuit : 500 Mo de base, très largement assez pour ce jeu.

## Optionnel : frontend sur Vercel

Inutile dans la plupart des cas, mais possible : déploie le dossier
`public/` sur https://vercel.com (gratuit), puis dans `public/app.js`
remplace la ligne `const SERVER = ...` par l'adresse WebSocket de ton
serveur Render, par exemple :
`const SERVER = 'wss://morpion-en-ligne.onrender.com';`
Le serveur Render reste nécessaire pour le temps réel et les comptes.

## Règles et fonctions

- **Compte** : nom unique + mot de passe (4 caractères minimum, haché).
  La session reste connectée dans le navigateur (jeton en `localStorage`).
- **Lobby** : tous les joueurs inscrits, avec statut 🟢 en ligne,
  🎮 en partie, ⚪ hors ligne, et leur bilan victoires/défaites.
- **Défi** : bouton « Défier » sur un joueur en ligne ; il reçoit une
  invitation à accepter ou refuser (expire après 60 s). Pas de code à saisir.
- **Classement** : victoires, défaites, parties jouées (manches comptées,
  abandon = défaite). Les parties d'invités sans compte ne comptent pas
  pour l'invité ; si un joueur connecté affronte un invité, son résultat
  compte quand même.
- **Historique** : tes 30 dernières manches (adversaire, résultat, date).
- **Partie privée par code** : un joueur crée, il reçoit un code de
  6 caractères, l'autre rejoint avec ce code, avec ou sans compte.
  Si tu es déconnecté, reconnecte-toi avec le même nom et le même code
  pour reprendre ta place. Les suivants qui rejoignent sont spectateurs.
- **Plateau sans limites** : glisse pour te déplacer, boutons + / − pour
  zoomer, « Centrer » pour revenir au dernier coup.
- **Victoire** : 5 symboles alignés (horizontal, vertical ou diagonale).
- **Chronomètres** : temps écoulé de la partie + 60 s par coup.
- **Chat** : visible par les deux joueurs (et les spectateurs), messages
  rapides inclus.

## Fichiers

- `server.js` — serveur Node + WebSocket (comptes, lobby, jeu)
- `public/index.html`, `public/style.css`, `public/app.js` — le site
- `data/db.json` — créé automatiquement (comptes/classement), ne pas
  envoyer sur GitHub (déjà dans `.gitignore`)
- `package.json` — dépendance unique : `ws`
- `render.yaml` — configuration Render prête à l'emploi
- `supabase-schema.sql` — tables Supabase à coller dans le SQL Editor

# JLD Studio et Directus

Le [Studio visuel](https://studio-dev-fda3d7e9.up.railway.app) et [Directus](https://directus-dev-9845f670.up.railway.app/admin) sont hébergés dans Railway, projet `jld-cms`, environnement `dev`. Directus 12.6.1 utilise PostgreSQL 18 et un volume persistant `/directus/uploads`. Les sauvegardes Railway quotidiennes et hebdomadaires sont activées sur les deux volumes. Les identifiants de déploiement non sensibles figurent dans `deployment.json`.

## Édition

Le Studio propose les 11 pages dans les trois langues existantes, l'édition directe des textes sur la page, les images et leurs textes alternatifs, les liens, les champs de formulaire et les titres/descriptions SEO. Les changements de langue sont indépendants. Les gabarits, nouvelles routes et fonctions d'Olivia restent gérés dans le code.

1. Choisir la page et la langue, puis cliquer sur un texte ou une image. Le panneau permet aussi de rechercher les contenus.
2. **Guardar borrador** conserve les changements privés dans Directus. Une sauvegarde concurrente est refusée et demande un rechargement.
3. **Actualizar vista previa** copie le brouillon dans les contenus publiés du CMS et déclenche exclusivement le build de `dev`.
4. Le Studio confirme la mise à jour seulement quand l'empreinte `/site-version.json` de la preview correspond au contenu du CMS. Une erreur ou un délai dépassé ne sont jamais présentés comme une publication réussie.

Le domaine public conserve son déploiement actuel. `main` est la branche de production configurée, mais au début de cette migration le déploiement public provenait de `fix/olivia-widget-auth`, commit `366dad5`. Les deux branches ont été fusionnées dans `dev`. Aucun changement de branche ou de code de production n'est effectué par le Studio.

## Migration DatoCMS

Les contenus publiés accessibles à l'API de livraison ont été exportés depuis le build Vercel qui disposait déjà de la clé : 6 pages, 5 services et 2 salons. Les collections `pages`, `services`, `salons` conservent leurs identifiants et champs ; `migration_archive` conserve l'export original. Les brouillons non accessibles à cette API ne sont pas inclus dans cet export. DatoCMS et ses variables existantes sont conservés pour référence et retour arrière ; le nouveau site sur `dev` ne les utilise plus.

Les 33 fiches `site_pages` couvrent aussi les contenus qui restaient dans le code. Leur carte `published` contient les modifications utilisées par le build et `draft` les changements privés. Les clés des champs sont calculées sur le contenu source. Un champ supprimé ou déplacé de façon incompatible provoque un échec du build si une modification CMS ne peut plus être appliquée. Les médias des pages sont copiés dans la bibliothèque privée Directus ; le front continue de servir les originaux locaux jusqu'au choix d'une nouvelle image.

Le seed `bootstrap.mjs` ajoute uniquement les fiches et images manquantes : il n'écrase pas les éditions. Les sources générées et l'export local sont ignorés par Git. Ne pas relancer un seed pour recréer une fiche supprimée volontairement sans en vérifier la raison.

## Accès et secrets

Connexion au Studio avec le compte Directus du propriétaire. La remise initiale est enregistrée localement, en mode `0600`, dans `~/.local/share/jld-studio/access.json`. Les variables de bootstrap ne remplacent pas un mot de passe déjà modifié dans Directus. Aucun mot de passe, jeton ou hook n'est enregistré dans Git ou envoyé au navigateur.

Le Studio utilise les droits du compte connecté et stocke la session dans un cookie chiffré, HttpOnly et Secure en ligne. Les écritures vérifient l'origine et les types de champs, les textes riches sont nettoyés, et les images acceptées sont JPG/PNG/WebP jusqu'à 10 Mo. L'aperçu neutralise les scripts et formulaires du site.

Le compte `Website build` a uniquement un droit de lecture sur les collections du site et les fichiers. Le palier Directus Core interdit la sélection restrictive des champs de permissions ; ce compte technique peut donc lire les cartes de brouillons. Le code du build demande et applique uniquement `published`. Son jeton reste côté serveur, limité à Vercel Preview, branche `dev`.

Le hook de reconstruction est épinglé à `dev`. Le secret de vérification de la preview reste sur Railway Studio. Aucun compte ou jeton d'une autre réalisation, y compris Nathalie, n'est réutilisé.

## Développement et livraison

```sh
npm ci
npm test
npm run test:cms
npm run check
# Build local avec les données et le compte de lecture du CMS JLD dev :
railway run --no-local --service directus --environment dev -- node cms/deploy-studio.mjs
# Déploiement du front, exclusivement sur dev pendant la migration :
vercel deploy --yes
```

`deploy-studio.mjs` reconstruit le site puis envoie au service Studio une liste minimale de fichiers et les sources d'aperçu générées. Cette commande évite de déployer les secrets locaux ou les métadonnées Vercel. Il faut relivrer le Studio après un changement de gabarit pour garder ses sources en accord avec le build de la preview. Les changements de contenus n'exigent pas de redéploiement du Studio.

Quand `DIRECTUS_URL` est défini, toute erreur CMS ou image nécessaire interrompt le build et conserve le déploiement précédent. Sans cette variable, les contenus locaux servent de base au développement. Les médias choisis depuis Directus sont copiés dans `dist/_cms/` au build et servis par Vercel sans jeton public.

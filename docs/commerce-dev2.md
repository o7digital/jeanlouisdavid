# Boutique et réservations · dev2

Le pilote reste dans l’aperçu protégé Vercel de `dev2`. La branche contient le site de `main` et le travail Directus de `dev`. Le build refuse la cible Production. Les nouvelles pages ne doivent pas apparaître dans le sitemap public, et aucun domaine client ne doit être associé au pilote.

| Parcours | Source à connecter | Règle de test |
| --- | --- | --- |
| Boutique | Service `commerce` du projet Railway `jld-cms`, environnement `dev2` | Le backend Railway gère les prix MXN, les variantes, le stock par salon et les commandes. La gamme Jean Louis David est inactive par défaut. |
| Offres et promotions des produits | Catalogue Railway | Les offres programmées s’affichent dans le filtre de `/tienda/`. Le backend applique le prix valable au moment de la commande. |
| Réservation | Agenda de test JLD pour Santa Fe et Polanco | Le salon, le service et la durée déterminent les créneaux ; les produits pourront être ajoutés à la réservation une fois le catalogue disponible. |
| Paiement | Stripe en mode test | Tant que le compte de test n’est pas raccordé, la boutique crée uniquement des commandes sans encaissement et libère le stock après annulation ou 15 minutes. |

Pour la première importation : SKU, nom, variante ou contenance, prix MXN, stock par salon et visuel autorisé. Pour les rendez-vous : service, durée, prix ou acompte, horaires par salon et éventuelles indisponibilités. Utiliser exclusivement des commandes, contacts et créneaux de test sur `dev2`.

Le panneau de gestion de la boutique est sur `https://commerce-dev2.up.railway.app/gestion/`. Le service et son mode de gestion sont dans `commerce/` du dépôt `o7digital/backend-jld`. Les variables Vercel `JLD_COMMERCE_ORIGIN` et `JLD_COMMERCE_PROXY_KEY` sont propres à la branche Preview `dev2` et utilisées seulement par `/api/commerce`.

L’agenda `/reservas/` utilise la base Neon dédiée `jld-agenda-dev2` sur l’aperçu Vercel. Les créneaux sont synthétiques, dans le fuseau `America/Mexico_City`. Une ligne ne peut être bloquée que par une seule requête ; le blocage est libérable par le même navigateur et expire au bout de dix minutes au maximum. L’écran ne collecte pas de données client et ne confirme aucune réservation réelle ni aucun paiement.

Pour remplir les 21 jours suivants, récupérer les variables Preview du projet sur `dev2` dans un fichier ignoré puis exécuter `node --env-file=.env.agenda.local scripts/seed-test-agenda.mjs --test-only`. La commande ajoute uniquement les créneaux manquants. La connexion Neon doit rester dans Preview sous le préfixe `JLD_AGENDA_`.

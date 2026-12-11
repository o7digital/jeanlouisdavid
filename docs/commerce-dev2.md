# Boutique et réservations · dev2

Le pilote reste dans l’aperçu protégé Vercel de `dev2`. La branche contient le site de `main` et le travail Directus de `dev`. Le build refuse la cible Production. Les nouvelles pages ne doivent pas apparaître dans le sitemap public, et aucun domaine client ne doit être associé au pilote.

| Parcours | Source à connecter | Règle de test |
| --- | --- | --- |
| Boutique | Service `commerce` du projet Railway `jld-cms`, environnement `dev2` | Le backend Railway gère les prix MXN, les variantes, le stock par salon et les commandes. La gamme Jean Louis David est inactive par défaut. |
| Offres et promotions des produits | Catalogue Railway | Les offres programmées s’affichent dans le filtre de `/tienda/`. Le backend applique le prix valable au moment de la commande. |
| Réservation | Agenda de test JLD dans le même service Railway `commerce` | Sélectionner un salon et un service, puis ajouter des produits au panier si souhaité. Le créneau et le stock sont bloqués dans la même transaction. |
| Paiement | Stripe Checkout en mode test, configuré sur Railway `dev2` | Depuis l’aperçu de branche, un paiement de test confirmé côté serveur finalise la commande. L’annulation ou l’expiration libère le stock et le créneau. |

Pour la première importation : SKU, nom, variante ou contenance, prix MXN, stock par salon et visuel autorisé. Pour les rendez-vous : service, durée, prix ou acompte, horaires par salon et éventuelles indisponibilités. Utiliser exclusivement des commandes, contacts et créneaux de test sur `dev2`.

Le panneau de gestion de la boutique est sur `https://commerce-dev2.up.railway.app/gestion/`. Le service et son mode de gestion sont dans `commerce/` du dépôt `o7digital/backend-jld`. Les variables Vercel `JLD_COMMERCE_ORIGIN` et `JLD_COMMERCE_PROXY_KEY` sont propres à la branche Preview `dev2` et utilisées seulement par `/api/commerce`.

L’agenda `/reservas/` génère automatiquement les créneaux fictifs des 21 jours à venir, dans le fuseau `America/Mexico_City`. L’acompte fictif est de 100 MXN par service. Le premier blocage expire au bout de dix minutes. Le panier transfère ensuite la réservation vers la commande de test. Seule la confirmation Stripe côté serveur rend la réservation définitive dans l’agenda de test.

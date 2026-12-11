# Boutique et réservations · dev2

Le pilote reste dans l’aperçu protégé Vercel de `dev2`. La branche contient le site de `main` et le travail Directus de `dev`. Le build refuse la cible Production. Les nouvelles pages ne doivent pas apparaître dans le sitemap public, et aucun domaine client ne doit être associé au pilote.

| Parcours | Source à connecter | Règle de test |
| --- | --- | --- |
| Boutique | Boutique Shopify Sandbox JLD, catalogue Kérastase du salon | Prix MXN, variantes et stock issus du catalogue ; collection Jean Louis David séparée et inactive. |
| Offres et promotions des produits | Remises et variantes Shopify | Afficher les offres applicables aux produits actifs ; vérifier la remise dans le panier puis au paiement. Les promotions des salons restent dans Directus. |
| Réservation | Agenda confirmé pour Santa Fe et Polanco | Le salon, le service et la durée déterminent les créneaux ; les produits sont des ajouts au rendez-vous et ne réservent pas de créneau à eux seuls. Empêcher la double réservation et libérer un créneau dont le paiement n’aboutit pas. |
| Paiement | Checkout Shopify de la boutique de test | Vérifier la réussite, l’échec et l’annulation avec le mode test. Confirmer une réservation sur un paiement confirmé côté serveur, jamais sur le seul retour du navigateur. |

Pour la première importation : SKU, nom, variante ou contenance, prix MXN, stock par salon et visuel autorisé. Pour les rendez-vous : service, durée, prix ou acompte, horaires par salon et éventuelles indisponibilités. Utiliser exclusivement des commandes, contacts et créneaux de test sur `dev2`.

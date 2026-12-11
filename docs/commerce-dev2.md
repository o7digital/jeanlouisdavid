# Boutique et réservations · dev2

Le pilote reste dans l’aperçu protégé Vercel de `dev2`. La branche contient le site de `main` et le travail Directus de `dev`. Le build refuse la cible Production. Les nouvelles pages ne doivent pas apparaître dans le sitemap public, et aucun domaine client ne doit être associé au pilote.

| Parcours | Source à connecter | Règle de test |
| --- | --- | --- |
| Boutique | Boutique Shopify Sandbox JLD, catalogue Kérastase du salon | Prix MXN, variantes et stock issus du catalogue ; collection Jean Louis David séparée et inactive. |
| Offres et promotions des produits | Remises et variantes Shopify | Afficher les offres applicables aux produits actifs ; vérifier la remise dans le panier puis au paiement. Les promotions des salons restent dans Directus. |
| Réservation | Agenda de test JLD pour Santa Fe et Polanco | Le salon, le service et la durée déterminent les créneaux ; les produits pourront être ajoutés à la réservation une fois le catalogue disponible. |
| Paiement | Checkout Shopify de la boutique de test | Vérifier la réussite, l’échec et l’annulation avec le mode test. Confirmer une réservation sur un paiement confirmé côté serveur, jamais sur le seul retour du navigateur. |

Pour la première importation : SKU, nom, variante ou contenance, prix MXN, stock par salon et visuel autorisé. Pour les rendez-vous : service, durée, prix ou acompte, horaires par salon et éventuelles indisponibilités. Utiliser exclusivement des commandes, contacts et créneaux de test sur `dev2`.

L’agenda `/reservas/` utilise la base Neon dédiée `jld-agenda-dev2` sur l’aperçu Vercel. Les créneaux sont synthétiques, dans le fuseau `America/Mexico_City`. Une ligne ne peut être bloquée que par une seule requête ; le blocage est libérable par le même navigateur et expire au bout de dix minutes au maximum. L’écran ne collecte pas de données client et ne confirme aucune réservation réelle ni aucun paiement.

Pour remplir les 21 jours suivants, récupérer les variables Preview du projet sur `dev2` dans un fichier ignoré puis exécuter `node --env-file=.env.agenda.local scripts/seed-test-agenda.mjs --test-only`. La commande ajoute uniquement les créneaux manquants. La connexion Neon doit rester dans Preview sous le préfixe `JLD_AGENDA_`.

AGENT PEDAGOGIQUE MULTIMODAL — PACK TECHNIQUE v2.0
Date : 24 novembre 2026

CONTENU DU PACK
1. Agent_Pedagogique_Cahier_des_charges_v2.0.docx
   Cahier des charges autonome, version modifiable.
2. Agent_Pedagogique_Cahier_des_charges_v2.0.pdf
   Version PDF du même cahier des charges.
3. schema_postgresql_v1.0.sql
   Schéma initial de référence (30 tables), pour une base neuve.
4. MPD_PostgreSQL_v2.0_migration.sql
   Migration additive v1.0 vers v2.0 (7 tables ajoutées, cible 37 tables).
5. architecture_v2.png, lineage_v2.png, mcd_v2.png
   Diagrammes d'architecture, de traçabilité et MCD simplifié.

ORDRE D'APPLICATION SQL
A. Créer une base PostgreSQL 16+ de test.
B. Installer/autoriser l'extension pgvector compatible avec la version PostgreSQL visée.
C. Exécuter schema_postgresql_v1.0.sql une seule fois sur cette base neuve.
D. Sauvegarder la base et vérifier les 30 tables v1.0.
E. Créer dans l'IaC les rôles DB séparés app_runtime, app_worker et app_admin.
   Aucun de ces rôles ne doit être le propriétaire des tables ni disposer de BYPASSRLS.
   Accorder uniquement les privilèges minimaux requis ; les droits de colonnes sensibles
   (ex. statut et vérification d'adresse de courriel) doivent être restreints au service d'identité.
F. Exécuter MPD_PostgreSQL_v2.0_migration.sql sur la copie de test.
G. Vérifier les 7 nouvelles tables, les FK composites, les index, les policies RLS/FORCE RLS.
H. Effectuer le backfill des SourceBlocks et du mapping resource_chunk_blocks.
I. Ré-embedder les chunks hérités marqués legacy-unverified-1536 avant toute recherche vectorielle.
J. Tester les policies en tant que app_runtime avec au moins deux utilisateurs et deux organisations.
K. Mesurer durée, locks et espace index ; préparer un plan de déploiement et de rollback avant production.

ATTENTION
- La migration v2.0 est additive, non idempotente et prévue pour une base ayant reçu le schéma v1.0.
  Elle ajoute 7 tables (37 au total), des FK composites garantissant qu'un chunk et sa page
  appartiennent à la même version de ressource, ainsi que la protection d'immuabilité des
  métadonnées de fichier publiées.
- Ne pas exécuter directement sur une base de production sans répétition sur une copie anonymisée,
  sauvegarde vérifiée, fenêtre de migration et validation des tests RLS.
- Le script a fait l'objet d'une revue statique, mais n'a pas été exécuté sur un serveur PostgreSQL
  dans cet environnement. Il n'est donc pas certifié par une exécution réelle.
- Les policies RLS supposent que le middleware valide le JWT et l'appartenance organisationnelle
  avant de définir app.user_id et app.org_id avec SET LOCAL dans chaque transaction. Les claims
  ne doivent jamais être repris directement d'un champ envoyé par le navigateur.
- Les lectures parentales des progrès exigent un lien responsable-apprenant actif ET un
  guardian_consents accordé, non révoqué, dont le périmètre comprend learning_content ou
  all_required. Un simple lien de parenté ne suffit pas.
- Les rosters de cours ne sont pas publics : un apprenant lit sa propre appartenance ; le
  propriétaire et les membres de l'organisation d'un cours partagé peuvent lire le roster.
- app_worker et app_admin sont des rôles de service à isoler du trafic navigateur et des sessions
  utilisateur. Leur authentification, réseau, secrets et grants doivent être configurés dans l'IaC.
- La cible de 5 000 sessions simultanées est une cible de recette, pas une capacité démontrée.
  Elle doit être vérifiée par le plan de charge décrit dans le cahier des charges.

HYPOTHÈSES TECHNIQUES DE RÉFÉRENCE
- PostgreSQL 16+ et pgvector.
- Embedding de départ : text-embedding-3-small, 1 536 dimensions ; ne jamais mélanger les espaces
  d'embedding. Prévoir une nouvelle colonne/table et un re-embedding pour changer de modèle.
- Hébergement de référence décrit : AWS Paris, services managés multi-AZ et application conteneurisée.
- Le choix final des prestataires IA, OCR, transcription, prix et engagements contractuels doit être
  confirmé par benchmark et analyse des conditions de traitement des données.

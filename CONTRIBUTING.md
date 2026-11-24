# Guide de Contribution — Agent Pédagogique Multimodal v2.0

## Règles impératives

1. **Aucune suppression de fonctionnalité P0** définie dans le cahier des charges v2.0.
2. **Sécurité RLS intacte** : ne jamais désactiver `ENABLE/FORCE ROW LEVEL SECURITY` ni contourner une contrainte SQL pour faire passer un test.
3. **Traçabilité des migrations** : `001_schema_postgresql_v1.0.sql` et `002_MPD_PostgreSQL_v2.0_migration.sql` sont immuables ; toute évolution passe par une migration additive numérotée (`003_...`, `004_...`) accompagnée de tests de non-régression.
4. **Honnêteté des tests et métriques** : ne marquer `PASS` dans `docs/PROJECT_STATUS.md` et `docs/ACCEPTANCE_REPORT.md` qu'après exécution réelle et réussie des tests correspondants.
5. **Secrets** : ne jamais committer `.env`, clés API ou identifiants de base de données.

## Vérifications avant soumission

```bash
cd backend && pytest -v
cd apps/web && npm run lint && npm test && npm run build
```

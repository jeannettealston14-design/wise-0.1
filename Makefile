.PHONY: up down migrate test test-backend test-rls test-web lint build

up:
	docker compose up -d --build

down:
	docker compose down

migrate:
	./scripts/migrate.sh

test: test-backend test-web

test-backend:
	cd backend && pytest -v

test-rls:
	cd backend && pytest -v tests/test_database_rls.py

test-web:
	cd apps/web && npm test

lint:
	cd backend && ruff check app workers tests
	cd apps/web && npm run lint

build:
	cd apps/web && npm run build

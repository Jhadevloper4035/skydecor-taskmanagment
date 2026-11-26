.PHONY: dev dev-build dev-down dev-logs prod prod-down prod-logs backend-install frontend-install

dev-up:
	docker compose up -d 

dev-build:
	docker compose up --build

dev-down:
	docker compose down

dev-logs:
	docker compose logs -f

prod:
	docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d

prod-down:
	docker compose --env-file backend/.env.production -f docker-compose.prod.yml down

prod-logs:
	docker compose --env-file backend/.env.production -f docker-compose.prod.yml logs -f

backend-install:
	cd backend && npm install

frontend-install:
	cd frontend && npm install

# Starship HUD - Development Commands
# Usage: just <command>

# Default command - show help
default:
    @just --list

# === Development ===

# Start all development servers (backend + frontend)
dev:
    @echo "Starting development servers..."
    @just backend &
    @just frontend

# Start backend development server
backend:
    cd backend && uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Start frontend development server
frontend:
    cd frontend && npm run dev

# Restart backend development server
restart-backend:
    @echo "Restarting backend..."
    @pkill -f "uvicorn app.main:app" || true
    @sleep 1
    @just backend

# Restart frontend development server
restart-frontend:
    @echo "Restarting frontend..."
    @pkill -f "vite" || true
    @sleep 1
    @just frontend

# Restart all development servers
restart:
    @echo "Restarting all servers..."
    @pkill -f "uvicorn app.main:app" || true
    @pkill -f "vite" || true
    @sleep 1
    @just dev

# === Setup ===

# Initial setup - install all dependencies
setup: setup-backend setup-frontend

# Setup backend dependencies
setup-backend:
    cd backend && uv sync

# Setup frontend dependencies
setup-frontend:
    cd frontend && npm install

# === Database ===

# Rebuild database with seed data
db-rebuild:
    @echo "Rebuilding database with demo data..."
    rm -f backend/data/starship.db
    cd backend && uv run python -m app.create_template_db ./data/starship.db
    @echo "Done. Database ready at backend/data/starship.db"

# Rebuild database without seed data (blank schema + migrations only)
db-blank:
    @echo "Rebuilding blank database..."
    rm -f backend/data/starship.db
    cd backend && SEED_DEMO_SHIP=false uv run python -c "import asyncio; from app.database import init_db; asyncio.run(init_db())"
    @echo "Done. Blank database ready at backend/data/starship.db"

# Reset database with seed data (alias for db-rebuild)
db-reset: db-rebuild

# Open database with sqlite3 CLI
db-shell:
    sqlite3 backend/data/starship.db

# Show applied database migrations
db-version:
    @sqlite3 backend/data/starship.db "SELECT version, applied_at, description FROM _schema_version ORDER BY version"

# === Testing ===

# Run all tests
test: test-backend test-frontend

# Run backend tests
test-backend:
    cd backend && uv run pytest -n auto --maxfail=5

# Run frontend unit tests (Vitest), then browser tests (Playwright, own ports and database)
test-frontend:
    cd frontend && npm test && npm run test:e2e

# === Linting ===

# Run all linters
lint: lint-backend lint-frontend

# Lint backend code
lint-backend:
    cd backend && uv run ruff check --fix .

# Lint frontend code
lint-frontend:
    cd frontend && npm run lint

# === Formatting ===
# Run all formatters (the frontend has none; ESLint covers it)
format: format-backend

# Format backend code
format-backend:
    cd backend && uv run ruff format .

# === Quality ===
# Run all quality checks (lint + format)
quality: lint format test

# Everything GitHub checks, changing nothing
ci:
    cd backend && uv lock --check && uv run ruff check .
    cd frontend && npm run lint && npm run build
    just test

quality-backend: lint-backend format-backend test-backend

quality-frontend: lint-frontend test-frontend

# === Building ===

# Build for production
build: build-frontend build-docker

# Build frontend for production
build-frontend:
    cd frontend && npm run build

# Build Docker images
build-docker:
    docker compose build

# === Docker ===

# Build this code and start it with Docker Compose
up:
    docker compose up -d --build

# Stop Docker Compose
down:
    docker compose down

# View Docker logs
logs:
    docker compose logs -f

# Rebuild and restart
rebuild:
    docker compose down
    docker compose build
    docker compose up -d

# === Utilities ===

# Clean build artifacts
clean:
    rm -rf backend/__pycache__ backend/.pytest_cache
    rm -rf frontend/node_modules frontend/dist
    rm -rf .direnv

# Generate API docs (opens in browser)
api-docs:
    @echo "API docs available at http://localhost:8000/docs"
    open http://localhost:8000/docs || xdg-open http://localhost:8000/docs

# Check if services are healthy
health:
    @echo "Backend:"
    @curl -s http://localhost:8000/api/health | jq . || echo "Backend not running"
    @echo ""
    @echo "Frontend:"
    @curl -s http://localhost:3000 > /dev/null && echo "Frontend running" || echo "Frontend not running"

# === Documentation ===

# Start documentation development server
docs:
    cd backend && uv run mkdocs serve -a 0.0.0.0:8001 -f ../mkdocs.yml

# Build documentation for production
docs-build:
    cd backend && uv run mkdocs build -f ../mkdocs.yml

# Serve production documentation build locally
docs-serve:
    cd backend && uv run mkdocs serve -a 0.0.0.0:8001 -f ../mkdocs.yml

# Setup documentation dependencies
setup-docs:
    cd backend && uv sync --extra docs

# Start all servers (backend + frontend + docs)
dev-all:
    @echo "Starting all development servers..."
    @just backend &
    @just frontend &
    @just docs

# === Release Management ===

# Publish a version, from notes you wrote: just release 2026.12.0 notes.md
# GitHub then tests it again, builds the image and pushes it to ghcr.io
release version notes:
    @test -f "{{ notes }}" || { echo "Write the notes first: what changed, for the people who use it."; exit 1; }
    @echo "{{ version }}" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "A version looks like 2026.12.0"; exit 1; }
    git fetch -q origin main
    @git diff --quiet origin/main || { echo "This isn't what is on GitHub's main. Merge and pull first."; exit 1; }
    gh release create "v{{ version }}" --target main --title "v{{ version }}" --notes-file "{{ notes }}" --latest

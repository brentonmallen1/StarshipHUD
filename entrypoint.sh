#!/bin/bash
set -e

DB_PATH="/app/data/starship.db"
TEMPLATE_PATH="/app/template.db"
SEED="${SEED_DEMO_SHIP:-true}"

echo "=== Starship HUD (Unified Container) ==="

# Database initialization
if [ ! -f "$DB_PATH" ]; then
    echo "[init] No database found at $DB_PATH"
    if [ "$SEED" = "true" ] && [ -f "$TEMPLATE_PATH" ]; then
        echo "[init] Copying template database (SEED_DEMO_SHIP=true)..."
        cp "$TEMPLATE_PATH" "$DB_PATH"
        echo "[init] Template database installed with demo data."
    else
        echo "[init] Skipping template (SEED_DEMO_SHIP=$SEED). Blank database will be created at startup."
    fi
else
    echo "[init] Existing database found. Migrations will be applied if needed."
fi

# Behind another reverse proxy every visitor has the proxy's address, and the login limit
# would treat them as one. Only a named proxy is believed: anyone can send this header.
if [ -n "${TRUSTED_PROXY:-}" ]; then
    {
        for proxy in ${TRUSTED_PROXY//,/ }; do echo "set_real_ip_from $proxy;"; done
        echo "real_ip_header X-Forwarded-For;"
        echo "real_ip_recursive on;"
    } > /etc/nginx/conf.d/trusted-proxy.conf
else
    rm -f /etc/nginx/conf.d/trusted-proxy.conf
fi

# Start nginx in background
echo "[start] Starting nginx..."
nginx

# Start uvicorn in foreground. Open screens hold a live-update stream that never ends by
# itself; without the limit Docker kills the app before the database is closed.
echo "[start] Starting backend API..."
exec uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 3

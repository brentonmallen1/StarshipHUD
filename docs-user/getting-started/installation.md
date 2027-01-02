# Installation

Starship HUD is deployed using Docker. This guide covers setup on general Docker environments and Unraid.

## Prerequisites

- Docker and Docker Compose installed
- A machine accessible to your players (local network or internet)

> **New to Docker?** Download [Docker Desktop](https://www.docker.com/products/docker-desktop/) for Windows, Mac, or Linux. Install it, start it, and you're ready.

## Quick Start with Docker Compose

The recommended way to run Starship HUD is using Docker Compose.

1. **Clone the repository:**

    ```bash
    git clone https://github.com/brentonmallen1/StarshipHUD.git
    cd StarshipHUD
    ```

    Or download and extract the ZIP file.

2. **Start the application:**

    ```bash
    docker compose up -d
    ```

    The first time you run this, Docker downloads the latest release. Later starts are nearly instant.

3. **Access the HUD** at `http://localhost:7891`

The app starts without a ship and asks which one you want to start from. See [First Run](first-run.md).

## Unraid Deployment

### Using the template (Recommended)

1. In the Unraid terminal, download the template:

    ```bash
    wget -P /boot/config/plugins/dockerMan/templates-user \
      https://raw.githubusercontent.com/brentonmallen1/StarshipHUD/main/unraid/starship-hud.xml
    ```

2. In the **Docker** tab, choose **Add Container** and pick **starship-hud** from the templates
3. Check the port and the data folder, then choose **Apply**

The Docker tab offers an update when a new version is released.

### Using Docker Compose

1. SSH into your Unraid server or use the terminal

2. Clone the repository:

    ```bash
    cd /mnt/user/appdata
    git clone https://github.com/brentonmallen1/StarshipHUD.git starship-hud
    cd starship-hud
    ```

3. (Optional) Create an environment file to customize settings:

    ```bash
    cp .env.example .env
    # Edit .env to change the port, or to turn on logins and set ADMIN_PASSWORD
    ```

4. Start the containers:

    ```bash
    docker compose up -d
    ```

5. Access the HUD at `http://your-unraid-ip:7891`

## Configuration

### Environment Variables

Create a `.env` file (copy from `.env.example`) to customize:

| Variable | Description | Default |
|----------|-------------|---------|
| `DOCKER_PORT` | Port for the HUD | `7891` |
| `DATA_DIR` | Folder for the database and uploads | `./data` |
| `AUTH_ENABLED` | Require login to access the app | `false` |
| `SECRET_KEY` | Signs sessions; at least 32 characters if you set it | generated |
| `SESSION_COOKIE_SECURE` | Set to `true` when the HUD is served over HTTPS | `false` |
| `TRUSTED_PROXY` | Address or network of a [reverse proxy](#reverse-proxy-optional) in front of the HUD | none |
| `ADMIN_USERNAME` | Initial admin username | `admin` |
| `ADMIN_PASSWORD` | Initial admin password (random if not set) | printed to console |

### Persistent Storage

The database (`starship.db`) and uploaded media (`uploads/`) live in the folder that `DATA_DIR`
names, `./data` unless you change it. They persist across restarts and rebuilds.

## Stopping and Starting

```bash
# Stop the application
docker compose down

# Start it again
docker compose up -d

# View logs if something seems wrong
docker compose logs -f
```

## Updating

```bash
cd /path/to/starship-hud
git pull
docker compose pull
docker compose up -d
```

To stay on one version, set it in `.env`, for example `TAG=v2026.12.0`.

When a new version changes the database, the app first copies it to `backups/` in the data
directory (for example `starship-2026-12-26-before-upgrade-from-v49.db`). To go back, stop the
app, delete `starship.db-wal` and `starship.db-shm` if they are there, replace `starship.db` with that
copy, and start the version you had before (`TAG`). If an upgrade
step fails, the app undoes it and does not start; the log says which step failed.

## Backup

Copy the whole data folder: the database alone leaves out uploaded images and sounds. Stop the
app first, so the copy is complete.

```bash
docker compose down
cp -r ./data ~/starship-hud-backup-$(date +%Y%m%d)
docker compose up -d
```

If you set `DATA_DIR`, copy that folder instead of `./data`. To restore, stop the app and put the
copy back in its place.

## Reverse Proxy (Optional)

If using Nginx Proxy Manager or similar:

1. Point your domain to the server IP
2. Configure proxy host:
    - Domain: `hud.yourdomain.com`
    - Forward Hostname: `localhost` (or server IP)
    - Forward Port: `7891`
3. If you use HTTPS, set `SESSION_COOKIE_SECURE=true`
4. If you use logins, set `TRUSTED_PROXY` to the address or network the proxy connects from, for
   example `172.17.0.0/16`. Without it all visitors count as one, so a stranger's wrong passwords can
   lock everyone out for five minutes. To see the address, open the HUD through the proxy, then run
   `docker exec starship-hud tail -1 /var/log/nginx/access.log`: it is the first value.

The proxy must pass the original host name on, in `Host` or `X-Forwarded-Host`. Otherwise the app
refuses changes with "Changes from … are not allowed", because it cannot tell its own pages from
another site's. Most proxies do this by default.

## Changing Ports

To run on a different port, create a `.env` file:

```bash
# .env
DOCKER_PORT=8080
```

Then restart:

```bash
docker compose down
docker compose up -d
```

Access the HUD at `http://localhost:8080` (or whatever port you set).

## Troubleshooting

### Containers won't start

Check logs:

```bash
docker compose logs
```

The app and its API run in one container, `starship-hud`, so this shows everything.

### "Port already in use" error

Another application is using port 7891. Either stop that application or change the port in your `.env` file.

```bash
# Check what's using the port
lsof -i :7891
```

### Database issues

To start again with an empty database, stop the app, move the old database out of the way, and
start the app:

```bash
OLD=./data/old-$(date +%Y%m%d-%H%M%S)
docker compose down &&
  sudo mkdir "$OLD" &&
  sudo sh -c "mv ./data/starship.db* '$OLD'/" &&
  docker compose up -d
```

On Linux, Docker creates the data folder as root, so the move needs `sudo`. If you set `DATA_DIR`, use that folder instead of `./data`. All ships and logins are in the
database, so the app starts as on the first day. `docker compose down -v` erases nothing, because
the data is in a normal folder. Delete the `old-` folder when you are sure that you don't need it.

### Build errors

Docker downloads a finished image, so you only build if you want to run this folder's code. If that
build fails, try it from scratch:

```bash
docker compose build --no-cache
docker compose up -d
```

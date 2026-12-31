# Production Deployment & Operations Guide
## Grand View Hotel & Suites

### 1. Production Architecture Overview

In a production environment, the frontend is served as optimized static assets via Nginx or Cloudflare CDN, with API requests reverse-proxied to Node.js backend processes managed by PM2 or Docker containers.

```
                    ┌─────────────────────────┐
                    │     CLOUDFLARE / CDN    │
                    └────────────┬────────────┘
                                 │ HTTPS (443)
                                 ▼
                    ┌─────────────────────────┐
                    │      NGINX GATEWAY      │
                    ├────────────┬────────────┤
                    │ Static UI  │ /api Proxy │
                    └─────┬──────┴─────┬──────┘
                          │            │
            ┌─────────────┘            └─────────────┐
            ▼                                        ▼
┌───────────────────────┐                ┌───────────────────────┐
│   Vite Static Build   │                │   Node.js PM2 Cluster │
│     `/var/www/html`   │                │   `localhost:5000`    │
└───────────────────────┘                └───────────┬───────────┘
                                                     │
                                                     ▼
                                         ┌───────────────────────┐
                                         │      PostgreSQL       │
                                         │      (Port 5432)      │
                                         └───────────────────────┘
```

---

### 2. Environment Variables Specification

#### Backend (`backend/.env`)
```ini
NODE_ENV=production
PORT=5000

# Address of the PostgreSQL database. Managed databases need ?sslmode=require at the end
DATABASE_URL=postgres://<user>:<password>@<host>:5432/hotel_pms

# JWT Security
JWT_SECRET=<a long random text>
JWT_EXPIRES_IN=24h

# Hotel Fiscal Parameters
DEFAULT_TAX_RATE=0.15
DEFAULT_SERVICE_CHARGE=0.10

# CORS Allowed Origins
CORS_ORIGIN=https://grandviewhotel.com,https://pms.grandviewhotel.com
```

#### Frontend (`frontend/.env.production`)
```ini
VITE_API_URL=/api
```

---

### 3. Docker Compose Configuration

```yaml
version: '3.8'

services:
  postgres:
    image: postgres:16-alpine
    container_name: gvh_postgres
    restart: always
    environment:
      POSTGRES_USER: gvh
      POSTGRES_PASSWORD: ${DB_PASSWORD}
      POSTGRES_DB: hotel_pms
    volumes:
      - postgres_data:/var/lib/postgresql/data

  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: gvh_backend
    restart: always
    environment:
      - NODE_ENV=production
      - PORT=5000
      - DATABASE_URL=postgres://gvh:${DB_PASSWORD}@postgres:5432/hotel_pms
      - JWT_SECRET=${JWT_SECRET}
    depends_on:
      - postgres
    ports:
      - "5000:5000"

  frontend:
    build:
      context: ./frontend
      dockerfile: Dockerfile
    container_name: gvh_frontend
    restart: always
    ports:
      - "80:80"
    depends_on:
      - backend

volumes:
  postgres_data:
```

Put `DB_PASSWORD` and `JWT_SECRET` in a `.env` file next to the compose file; Docker Compose reads it. Never commit that file.

Before the first start, and after every update, run `npm run db:migrate` in `backend/` with the production `DATABASE_URL`.

For a new, empty database, put `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env` and run `npm run db:setup` once. It adds the settings, rooms, menu and one administrator, without guests or bookings. Never use `npm run seed` for a real hotel: it makes invented guests, and staff accounts whose passwords everybody can read in the code.

---

### 4. Nginx Reverse Proxy Configuration

```nginx
server {
    listen 80;
    server_name grandviewhotel.com pms.grandviewhotel.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name grandviewhotel.com pms.grandviewhotel.com;

    ssl_certificate /etc/letsencrypt/live/grandviewhotel.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/grandviewhotel.com/privkey.pem;

    root /var/www/hotel/frontend/dist;
    index index.html;

    # Gzip Compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;

    # API Proxy to Express Backend
    location /api/ {
        proxy_pass http://127.0.0.1:5000/api/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }

    # SPA Client Routing Fallback
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

---

### 5. Automated Database Backups

Daily cron job that saves the database with `pg_dump` while the hotel keeps working:
```bash
#!/bin/bash
set -euo pipefail
BACKUP_DIR="/backups/postgres"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
mkdir -p "$BACKUP_DIR"

pg_dump "$DATABASE_URL" --format=custom --file="$BACKUP_DIR/hotel_pms_$TIMESTAMP.dump"

# Retain last 30 days only
find "$BACKUP_DIR" -type f -name "hotel_pms_*.dump" -mtime +30 -delete
```

To put a backup back into an empty database: `pg_restore --no-owner --dbname="$DATABASE_URL" hotel_pms_<timestamp>.dump`

---

## Photos and scripts: keep them on the visitor's device
Files in `/assets`, `/photos` and `/models` have a version in their name, so browsers may keep them for a year. On Render, add these headers to the static site (Settings, Headers):

| Path | Header | Value |
|---|---|---|
| `/assets/*` | `Cache-Control` | `public, max-age=31536000, immutable` |
| `/photos/*` | `Cache-Control` | `public, max-age=31536000, immutable` |
| `/models/*` | `Cache-Control` | `public, max-age=31536000, immutable` |

## 3D pictures: only when the building or a room changes
The files in `frontend/public/models` are ready to use; a deployment needs no extra step. To change the 3D hotel or a room, run the
scripts in `frontend/scripts/3d` with Blender 5.3 (each file starts with its commands) and then, in `frontend`:
`npm run models -- <folder with the results> <folder with the free models>`. The free models come from the pages in
`frontend/scripts/3d/credits.json`.

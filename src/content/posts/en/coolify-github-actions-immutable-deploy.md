---
title: "Immutable Docker Deployments with Coolify and GitHub Actions: Bypassing Cloudflare via SSH Loopback and Hardening Production Containers"
author: "John Yang"
lang: en
pubDatetime: 2026-12-01T09:10:00+08:00
featured: true
category: edge-devops
tags:
  - Coolify
  - Docker
  - GitHub Actions
  - Cloudflare
  - DevOps
description: "Lessons from running production and demo workloads on self-hosted Coolify: multi-stage GHCR image builds, bypassing Cloudflare WAF on deploy webhooks via SSH loopback (127.0.0.1:8000), firewall baselines, and fixing real Docker volume and security pitfalls."
---

Moving production workloads off managed PaaS providers (Vercel, Heroku, Render) onto a self-hosted **Coolify** VPS is one of the highest-leverage infrastructure changes a small engineering team can make. Over the past year, I migrated and operated a multi-tenant B2B SaaS platform (Go backend + React frontend + PostgreSQL 17) on Coolify—running both a **live production instance** and a **public demo environment** on a single hardened Linux VPS.

When you actually run Coolify in production rather than a toy tutorial, Coolify's default "git pull and build on the VPS" workflow breaks down fast:

1. **Build-Time CPU/RAM Starvation**: Running `vite build` or compiling Go/Rust binaries directly on a production VPS competes with live user traffic and PostgreSQL memory.
2. **Cloudflare Proxy Blocking Webhooks**: Putting Coolify behind Cloudflare Proxy (orange cloud) protects the admin UI, but GitHub Actions runners hitting the public webhook URL frequently get challenged or blocked (`403`) by bot/WAF rules.
3. **Silent Container Runtime Traps**: Bind-mounting missing host files, running containers as `root`, or serving user uploads inline creates subtle outages and security vulnerabilities.

Here is the exact **Immutable Image + SSH Loopback** architecture I use in production, along with three real incidents we solved along the way.

---

## 1. Architecture: Separate CI Builds from VPS Orchestration

Instead of letting the VPS compile source code, GitHub Actions builds an immutable, minimal runtime image, pushes it to **GitHub Container Registry (GHCR)**, and notifies Coolify over an encrypted SSH tunnel hitting `127.0.0.1:8000`:

```text
GitHub Push (main)
   │
   ▼
GitHub Actions Runner
   ├── Stage 1: Build frontend assets (Vite / Astro / Next.js)
   ├── Stage 2: Compile backend binary (Go / Node / Python)
   └── Stage 3: Package minimal Alpine runtime → Push to GHCR
   │
   ▼  SSH (Port 22, dedicated Ed25519 key)
Production Linux VPS
   └── curl -X POST http://127.0.0.1:8000/api/v1/deploy?uuid=<APP_UUID>
          │
          ▼
       Coolify pulls immutable GHCR image & swaps container (zero-downtime)
```

---

## 2. Production Case Studies & Real Pitfalls We Solved

### Case 1: Dual-Environment Rollouts (Production + Demo) on One VPS

On our B2B SaaS deployment, we needed both a commercial production instance and a public `demo.<domain>` sandbox running on the same Coolify host without cross-contamination.

- **Problem**: Building two frontend bundles and two Go binaries on the VPS triggered OOM kills during concurrent deploys.
- **Solution**: GitHub Actions builds separate immutable tags from one codebase, pushes them to GHCR, and triggers two isolated Coolify application UUIDs (`COOLIFY_PROD_WEBHOOK_URL` and `COOLIFY_DEMO_WEBHOOK_URL`) via SSH loopback. During rollout, VPS CPU stays flat because the server only pulls compressed image layers and swaps containers.

### Case 2: Cloudflare Proxy Blocking GitHub Actions Webhooks

- **Problem**: After enabling Cloudflare Proxy on the Coolify dashboard domain, automated `POST` calls from GitHub Actions to `https://coolify.<domain>/api/v1/deploy` started failing intermittently with Cloudflare challenge pages. Whitelisting GitHub's dynamic IP ranges in Cloudflare WAF is brittle and widens exposure.
- **Solution**: Drop port `8000` completely on the VPS firewall and call `http://127.0.0.1:8000` locally inside an SSH session authenticated by a dedicated Ed25519 deploy key. Traffic never touches Cloudflare's edge WAF, and Coolify's API port is never reachable from the public internet.

### Case 3: The `/etc/machine-id` Empty-Directory Trap

- **Problem**: Our Go licensing/telemetry module read `/etc/machine-id` as a host anchor. On minimal Linux hosts (or Docker Desktop environments) where `/etc/machine-id` did not exist on the host, Docker's bind-mount silently created `/etc/machine-id` **as an empty directory** inside the container, breaking startup checks.
- **Solution**:
  1. On Linux hosts, verify `/etc/machine-id` is a regular 32-char hex file before mounting it read-only (`/etc/machine-id:/etc/machine-id:ro`). If missing on a minimal distro, run `systemd-machine-id-setup` once.
  2. On Docker Desktop / macOS / Windows hosts, never bind-mount a single file path—mount a named volume to a **directory** (e.g., `/var/lib/app/machine`) and have the app's startup `doctor` check fail fast with an explicit remediation message if `/etc/machine-id` is detected as a directory.

---

## 3. Reference Three-Stage Production `Dockerfile`

This pattern keeps final images tiny, deterministic, and non-root:

```dockerfile
# Stage 1: Frontend static build
FROM node:24-alpine AS web-builder
WORKDIR /web
COPY web/package.json web/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm run build

# Stage 2: Backend static binary
FROM golang:1.25-alpine AS api-builder
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . ./
COPY --from=web-builder /web/dist ./internal/static/dist
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/server ./cmd/server

# Stage 3: Minimal non-root runtime
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata \
    && addgroup -S app && adduser -S app -G app \
    && mkdir -p /app/uploads && chown -R app:app /app
WORKDIR /app
COPY --from=api-builder /out/server /app/server
USER app
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/readyz || exit 1
ENTRYPOINT ["/app/server"]
```

---

## 4. Complete GitHub Actions Workflow (`.github/workflows/deploy.yml`)

Store these secrets in your repository (`Settings → Secrets and variables → Actions`):

- `COOLIFY_SSH_HOST`, `COOLIFY_SSH_USER`, `COOLIFY_SSH_PORT` (`22`), `COOLIFY_SSH_KEY`
- `COOLIFY_API_TOKEN` (generated in Coolify `Keys & Tokens → API Tokens` with **`deploy`** scope only)
- `COOLIFY_WEBHOOK_URL`: `http://127.0.0.1:8000/api/v1/deploy?uuid=<COOLIFY_APP_UUID>&force=false`

```yaml
name: Build & Deploy to Coolify

on:
  push:
    branches: [main]

permissions:
  contents: read
  packages: write

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Log in to GHCR
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Build and push immutable image
        uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: |
            ghcr.io/${{ github.repository }}:${{ github.sha }}
            ghcr.io/${{ github.repository }}:latest
          cache-from: type=gha
          cache-to: type=gha,mode=max

      - name: Trigger Coolify deploy via SSH loopback
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.COOLIFY_SSH_HOST }}
          username: ${{ secrets.COOLIFY_SSH_USER }}
          port: ${{ secrets.COOLIFY_SSH_PORT }}
          key: ${{ secrets.COOLIFY_SSH_KEY }}
          script: |
            set -euo pipefail
            http_code=$(curl -sS -o /tmp/coolify_resp.txt -w "%{http_code}" -X POST \
              -H "Authorization: Bearer ${{ secrets.COOLIFY_API_TOKEN }}" \
              "${{ secrets.COOLIFY_WEBHOOK_URL }}")
            cat /tmp/coolify_resp.txt
            test "$http_code" -ge 200 -a "$http_code" -lt 300
```

---

## 5. Firewall, Storage & Security Checklist

Before pointing live traffic to your Coolify VPS, verify every item below:

1. **VPS Firewall (`ufw`)**:
   ```bash
   ufw default deny incoming
   ufw default allow outgoing
   ufw allow 22/tcp
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw enable
   ```
   Port `8000` remains unreachable externally; verify the deploy endpoint locally over SSH:
   ```bash
   curl -i -X POST \
     -H "Authorization: Bearer <COOLIFY_API_TOKEN>" \
     "http://127.0.0.1:8000/api/v1/deploy?uuid=<COOLIFY_APP_UUID>&force=false"
   ```
2. **Upload Security & Stored XSS Prevention**: Never serve user-uploaded `.svg` or `.html` files inline on your main app domain. Force `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` on download routes, validate magic bytes on upload, and stream large multipart uploads instead of buffering whole files in RAM.
3. **Startup `doctor` Pre-Flight**: Have your app verify database connectivity, writable `/app/uploads` permissions, and valid host identity on boot before accepting traffic on `/readyz`.
4. **Automated Off-Site Backups**: Schedule Coolify's PostgreSQL backup job to an S3-compatible bucket or Cloudflare R2 so a single VPS failure never costs you data.

---

### Need Help Setting Up Coolify or Migrating from Vercel/Heroku?

I offer fixed-scope, one-time production deployments on Fiverr—covering Coolify setup, Docker/Compose migration, GitHub Actions CI/CD, Cloudflare DNS/SSL, and clear handover documentation:

- **Fiverr Profile**: [fiverr.com/johnyang418](https://www.fiverr.com/johnyang418)

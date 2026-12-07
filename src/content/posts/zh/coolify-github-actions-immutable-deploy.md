---
title: "基于 Coolify + GitHub Actions 的不可变容器部署实践：SSH 回环绕过 Cloudflare 与生产容器加固"
author: "John Yang"
lang: zh
pubDatetime: 2026-12-01T09:10:00+08:00
featured: true
category: edge-devops
tags:
  - Coolify
  - Docker
  - GitHub Actions
  - Cloudflare
  - DevOps
description: "来自真实多租户生产环境的 Coolify 实战总结：GitHub Actions 多阶段构建 GHCR 不可变镜像、通过 SSH 回环（127.0.0.1:8000）绕过 Cloudflare WAF 拦截触发滚动部署，以及防火墙、持久化卷与容器安全加固避坑。"
---

把业务从 Vercel、Heroku 或 Render 等托管 PaaS 迁移到自建 **Coolify** VPS，是中小团队降低云成本最直接的手段。过去一年里，我将一套多租户 B2B SaaS 平台（Go 后端 + React 前端 + PostgreSQL 17）完整迁移并运行在 Coolify 上——在**同一台加固后的 Linux VPS 上同时承载正式生产环境与公开 Demo 演示环境**。

一旦进入真实生产期，Coolify 默认的“服务器拉源码本机编译”模式很快就会暴露出三个问题：

1. **构建期 CPU / 内存抢占**：在生产 VPS 上直接跑 `vite build` 或编译后端二进制，会与线上请求和 PostgreSQL 抢资源，极易引发 OOM。
2. **Cloudflare 代理拦截 Webhook**：Coolify 面板开启 Cloudflare 代理（小黄云）后，GitHub Actions 公网 Runner 调外部 Webhook 经常被 WAF / Bot 防护返回 `403` 拦截。
3. **容器运行时隐蔽坑**：宿主机缺失文件导致 bind-mount 变成空目录、以 `root` 运行容器、或允许内联渲染用户上传的 `.svg`/`.html` 引发存储型 XSS。

下面是我在生产环境落地的 **GHCR 不可变镜像 + SSH 回环触发** 完整方案，以及亲历的三个真实故障排查案例。

---

## 一、整体架构：CI 编译与 VPS 编排彻底解耦

服务器不再承担任何编译任务：GitHub Actions 负责构建极简不可变镜像并推送到 **GHCR**，随后通过加密 SSH 隧道在服务器本机回环请求 `127.0.0.1:8000` 通知 Coolify 滚动更新：

```text
GitHub Push (main)
   │
   ▼
GitHub Actions Runner
   ├── Stage 1：编译前端静态产物（Vite / Astro / Next.js）
   ├── Stage 2：编译后端静态二进制（Go / Node / Python）
   └── Stage 3：打包极简 Alpine 运行时 → 推送至 GHCR
   │
   ▼  SSH（22 端口，专用 Ed25519 密钥）
生产 Linux VPS
   └── curl -X POST http://127.0.0.1:8000/api/v1/deploy?uuid=<APP_UUID>
          │
          ▼
       Coolify 拉取不可变 GHCR 镜像并平滑替换容器（零停机）
```

---

## 二、真实生产案例与踩坑实录

### 案例 1：同台 VPS 跑“生产 + Demo”双环境零停机发布

在我们的 B2B SaaS 部署中，同一台 Coolify 宿主机需要同时运行商业生产版与 `demo.<domain>` 公开演示版。

- **问题**：早期在 VPS 本机并行构建两套前端与 Go 后端时，多次触发内存打满与 OOM Kill。
- **解法**：同一份源码在 GitHub Actions 中分别打包推送不可变镜像到 GHCR，再通过 SSH 回环分别触发两个独立的 Coolify 应用 UUID（`COOLIFY_PROD_WEBHOOK_URL` 与 `COOLIFY_DEMO_WEBHOOK_URL`）。上线时 VPS 仅拉取镜像层并替换容器，CPU 几乎无波动。

### 案例 2：Cloudflare Proxy 拦截 GitHub Actions Webhook（403）

- **问题**：Coolify 面板域名接入 Cloudflare Proxy 后，GitHub Actions 发起的部署回调频繁撞上 Cloudflare 质询页。若在 WAF 放行 GitHub 动态 IP 段，规则脆弱且会扩大暴露面。
- **解法**：在 VPS 外层防火墙彻底封死 `8000` 端口，改由 GitHub Actions 使用专用 Ed25519 密钥 SSH 连入宿主机，在本机回环调用 `http://127.0.0.1:8000`。请求不经过 Cloudflare 边缘节点，Coolify 控制面也完全不暴露在公网。

### 案例 3：Docker 挂载 `/etc/machine-id` 变成空目录的隐蔽故障

- **问题**：服务端授权与硬件锚点模块需要读取 `/etc/machine-id`。在部分精简版 Linux 宿主机（或 Docker Desktop 环境）中，由于宿主机缺失该文件，Docker 执行 bind-mount 时会静默在容器内创建一个同名**空目录**，导致启动核验直接报错。
- **解法**：
  1. Linux 宿主机挂载 `/etc/machine-id:/etc/machine-id:ro` 前，先确认它是存在的 32 位十六进制普通文件（缺失时执行一次 `systemd-machine-id-setup` 生成）；
  2. Docker Desktop 环境严禁挂载单文件路径，改将命名卷挂载到**目录**（如 `/var/lib/app/machine`），并在程序启动自检（`doctor`）中检测 `/etc/machine-id` 是否误成了目录，若是则立刻报错并打印宿主机修复指引。

---

## 三、三阶段生产级 `Dockerfile` 参考模板

该模板兼顾构建缓存速度、镜像体积与非 `root` 最小权限：

```dockerfile
# Stage 1: 前端静态产物构建
FROM node:24-alpine AS web-builder
WORKDIR /web
COPY web/package.json web/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm run build

# Stage 2: 后端静态二进制编译
FROM golang:1.25-alpine AS api-builder
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . ./
COPY --from=web-builder /web/dist ./internal/static/dist
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/server ./cmd/server

# Stage 3: 极简非 root 运行时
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

## 四、完整 GitHub Actions 工作流（`.github/workflows/deploy.yml`）

在仓库 `Settings → Secrets and variables → Actions` 配置以下 Secrets：

- `COOLIFY_SSH_HOST`、`COOLIFY_SSH_USER`、`COOLIFY_SSH_PORT`（`22`）、`COOLIFY_SSH_KEY`
- `COOLIFY_API_TOKEN`（在 Coolify `Keys & Tokens → API Tokens` 生成，仅勾选 **`deploy`** 权限）
- `COOLIFY_WEBHOOK_URL`：`http://127.0.0.1:8000/api/v1/deploy?uuid=<COOLIFY_APP_UUID>&force=false`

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

## 五、上线前防火墙、存储与安全核查清单

1. **VPS 外层防火墙（`ufw`）**：
   ```bash
   ufw default deny incoming
   ufw default allow outgoing
   ufw allow 22/tcp
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw enable
   ```
   外网严禁直连 `8000` 端口；接入 CI 前先在服务器本机执行以下测试：
   ```bash
   curl -i -X POST \
     -H "Authorization: Bearer <COOLIFY_API_TOKEN>" \
     "http://127.0.0.1:8000/api/v1/deploy?uuid=<COOLIFY_APP_UUID>&force=false"
   ```
2. **附件下载防存储型 XSS**：禁止在主域名下内联执行用户上传的 `.svg` 或 `.html`，下载响应强制携带 `Content-Disposition: attachment` 与 `X-Content-Type-Options: nosniff`；大文件上传使用流式解析，避免整包落入内存导致 OOM。
3. **启动自检（`doctor`）**：在容器对外提供 `/readyz` 流量前，自动核验数据库连通性、`/app/uploads` 非 `root` 可写权限及宿主机标识文件完整性。
4. **异地定时备份**：在 Coolify 中为 PostgreSQL 配置定时备份并同步至 S3 兼容存储或 Cloudflare R2，防止单机故障丢失数据。

---

### 需要 Coolify 搭建或 Vercel / Heroku 迁云协助？

我在 Fiverr 提供固定范围的一次性生产部署交付服务，涵盖 Coolify 安装、Docker / Compose 应用迁移、GitHub Actions CI/CD、Cloudflare DNS/SSL 配置以及英文交接文档：

- **Fiverr 主页**：[fiverr.com/johnyang418](https://www.fiverr.com/johnyang418)

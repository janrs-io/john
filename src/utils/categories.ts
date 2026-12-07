import type { CollectionEntry } from "astro:content";
import { postFilter } from "./postFilter";

export const CATEGORY_SLUGS = [
  "backend-go",
  "kubernetes",
  "linux-network",
  "edge-devops",
  "architecture-ai",
] as const;

export type CategorySlug = (typeof CATEGORY_SLUGS)[number];

export interface CategoryMeta {
  slug: CategorySlug;
  label: {
    en: string;
    zh: string;
  };
  description: {
    en: string;
    zh: string;
  };
}

export const CATEGORIES: readonly CategoryMeta[] = [
  {
    slug: "backend-go",
    label: {
      en: "Go & Backend",
      zh: "Go 与后端架构",
    },
    description: {
      en: "High-concurrency Go internals, gRPC pooling, RBAC, and distributed backend design.",
      zh: "高并发 Go 底层原理、gRPC 连接池、RBAC 权限模型与分布式后端架构实践。",
    },
  },
  {
    slug: "kubernetes",
    label: {
      en: "Kubernetes & Cloud Native",
      zh: "Kubernetes 与云原生",
    },
    description: {
      en: "Bare-metal Kubernetes HA deployment, Istio service mesh, and distributed tracing.",
      zh: "裸金属 Kubernetes 二进制高可用集群、Istio 服务网格与分布式链路追踪。",
    },
  },
  {
    slug: "linux-network",
    label: {
      en: "Linux & Networking",
      zh: "Linux 与网络运维",
    },
    description: {
      en: "Linux I/O models, Redis compilation, proxy routing, and network troubleshooting.",
      zh: "Linux I/O 模型、Redis 编译部署、代理分流与底层网络排障实录。",
    },
  },
  {
    slug: "edge-devops",
    label: {
      en: "Edge & DevOps",
      zh: "边缘计算与 DevOps",
    },
    description: {
      en: "Cloudflare Workers & D1, Coolify immutable deployments, CI/CD, and dev environments.",
      zh: "Cloudflare Workers 与 D1、Coolify 不可变部署、CI/CD 与工程开发环境搭建。",
    },
  },
  {
    slug: "architecture-ai",
    label: {
      en: "Architecture & AI",
      zh: "架构与 AI 工程",
    },
    description: {
      en: "Multi-agent AI engineering workflows and computer architecture fundamentals.",
      zh: "多 Agent AI 工程化工作流规范与计算机底层体系结构原理。",
    },
  },
];

const CATEGORY_MAP = new Map<string, CategoryMeta>(
  CATEGORIES.map(category => [category.slug, category])
);

export function getCategoryMeta(slug: string): CategoryMeta | undefined {
  return CATEGORY_MAP.get(slug);
}

export function getCategoryLabel(slug: string, locale = "en"): string {
  const meta = CATEGORY_MAP.get(slug);
  if (!meta) return slug;
  return locale === "zh" ? meta.label.zh : meta.label.en;
}

export function getCategoryDescription(slug: string, locale = "en"): string {
  const meta = CATEGORY_MAP.get(slug);
  if (!meta) return "";
  return locale === "zh" ? meta.description.zh : meta.description.en;
}

export function getCategoriesWithCount(posts: CollectionEntry<"posts">[]) {
  const filtered = posts.filter(postFilter);
  return CATEGORIES.map(category => ({
    ...category,
    count: filtered.filter(post => post.data.category === category.slug).length,
  }));
}

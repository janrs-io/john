# John Blog (AstroPaper v6 / Astro 7) — AI Agent Guidelines

## 1. Development Environment & Single Source of Truth (Debian 13 VM)

- **唯一代码真源**：本项目唯一开发与 Git 真源位于 `home-vps`（Debian 13 `ext4`）`/opt/stacks/john`（已停用 Windows 侧同步，严禁在 Windows 本地修改）。
- **连接与预览**：
  - 人类通过 IDE `Remote-SSH` 连接 `home-vps:/opt/stacks/john` 开发；
  - 容器 `john-web` 直接挂载 `/opt/stacks/john` 提供实时热更新预览（Vite / Astro Dev Server）。
- **宿主机可用工具链**：
  - Node.js `v26.13.1` / npm `11.20.0`、`git`（已配 GitHub SSH）、`rg`、`fd`、`jq`、`ast-grep (sg)`、`agy` CLI（`/usr/local/bin/agy`）。
- **提交前质量门禁**：
  ```bash
  npm run format:check && npm run lint && npm run build
  ```

---

## 2. Hallucination Prevention & Evidence-First Rules (Highest Priority)

1. **先查证再引用**：引用任何文件路径、博文标题、配置项、frontmatter 字段或命令前，必须先通过检索或读取当前文件核实存在性与拼写，严禁凭记忆编造。
2. **现状以实际文件为准**：判断某个配置、功能或文章是否已落地，必须以当前仓库文件与实际运行环境为准；规划或草案不得当成已完成状态。
3. **唯实证汇报**：仅可报告最后一次修改之后亲眼运行并看到全部通过的检查结果；未检查项必须如实标明“未验证”，严禁补全、推测或美化未打印的输出。
4. **禁猜需求与区分推断**：遇需求或边界有多种可能时，必须停下向用户澄清，禁止擅自假设；未直接从文件或日志观测到的结论，必须显式标明“推断”。

---

## 3. Security, Sanitization & Content Integrity

1. **安全与脱敏红线**：本项目为公开技术博客仓库，严禁将任何 API Secret、Access Token、数据库密码、代理密码、真实私有 IP/内部域名或未脱敏的敏感凭证写入仓库；将内部运维文档改写为公开作品集案例时，必须彻底去品牌化与脱敏。
2. **零内容误删边界**：调整目录、排版或修复链接时，严禁擅自删减已有博文正文与技术细节；涉及批量删除或结构性重构前，先列出修改清单等待确认。
3. **链接卫生**：公开博文内严禁出现 `file:///` 本地路径与 `#L` 行号锚点，避免构建断链或暴露本地环境信息。

---

## 4. Default Review Gate, Mode Declaration & Codex / agy Workflow

1. **每轮模式声明**：每轮回答开头必须声明 `模式=ANSWER`、`模式=REVIEW` 或 `模式=EXECUTE（方案X第N步）`。
2. **默认 `REVIEW` 模式**：未收到人类明确固定口令 `确认执行方案X第N步` 前，禁止创建、修改、删除任何文件或执行 Git 提交/推送/容器重启。
3. **变更卡与一次性授权白名单**：任何写操作前必须先输出方案编号、目标、文件白名单、非目标、命令白名单、风险、验证方式与停止点，并以独立 `text` 代码块给出具体的 `确认执行方案X第N步`；授权仅限已批准的白名单范围，完成后即失效。
4. **连续失败止损**：同一类报错、命令或构建校验连续修复 `2` 次仍未通过时，必须立即停止写入并汇报根因与上下文，严禁继续盲目试错。
5. **单写入者边界（如启用 Codex + agy 协同）**：Codex 负责只读评审与独立验收，统一通过 `agy -p --mode accept-edits --model gemini-4-hydrogen-medium --effort medium --print-timeout 10m < prompt.txt` 调度 `agy` 执行写入，严禁手写 JS/Node 流式包装脚本。

---

## 5. RAG 优先检索、汇报与防膨胀规范

1. **跨库写案例优先查 RAG（省 Token）**：将内部运维实录或工程方案脱敏改写为公开博客/作品集案例时，**优先调用 `rag` MCP 工具（`rag_search` 集合 `rakour_docs` 或 `janrs_code` + `rag_read`）**获取精确 `文件路径:行号` 后局部参考，严禁整仓盲搜。
2. **如实汇报 RAG 状态**：每次回复末尾必须附带一行状态，如实汇报是否调用了 RAG 及工具实际返回的命中条数与最高相关度 `score`（严禁编造或估算）：`[RAG: 已调用 | 集合: ... | 命中: N 条 | 最高相关度: 0.xxxx]` 或 `[RAG: 未调用（原因：...）]`。
3. **长对话防膨胀提醒**：单篇长文或功能收尾准备切换新任务时，主动提醒新开干净对话或执行 `/compact`，避免上下文滚雪球消耗 Token。

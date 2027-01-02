# 38 — Mock 数据与种子工厂（subsystem，已清空）

> 现状（2027-01-02，依据 `docs/RUNTIME-SPEC.md` §6「无虚拟数据」与看板 #61「禁止任何虚拟/假造数据」）：
> `shared/src/mock/` 下的演示数据工厂与 `backend/src/github/demo-data.ts` 已全部删除，`backend/src/seed.ts`
> 成为无操作的空种子。产品页面不使用任何 mock / demo / sample / 硬编码占位数据；无数据时显示真实空态与可执行入口。
> 本文档记录当前状态；历史上曾存在的工厂清单见 `docs/research/38-mock-data.md` 与 `docs/CLEANUP.md`（只读参考）。

## 范围

| 路径 | 现状 |
|---|---|
| `shared/src/mock/index.ts` | 空导出（`export {}`），不再提供 `createSeedBundle` 或任何 `createXxxMock()` 工厂；按路径 import 会失败而不是解析出演示数据 |
| `shared/src/mock/README.md` | 清空说明（24 个演示工厂文件已删除；真实数据来源为 GitHub REST、模型提供商存储与本地 SQLite） |
| `backend/src/seed.ts` | `seedDatabase(db)` 无操作，返回 `{ seeded: false, version: SEED_VERSION (3), inserted: {} }`，不写任何表 |
| `backend/src/github/demo-data.ts` | 已删除 |

## 真实数据来源

- GitHub：`backend/src/github/client.ts`（真实 REST；未登录/无 token 返回可读错误或空结果，页面显示登录引导）。
- 模型：`backend/src/llm/` 与 `backend/src/commands/providers.ts`（用户自己的 provider 配置与模型目录；未配置显示设置引导）。
- 本地记录：SQLite `kv` 与 `records` 集合中用户的真实操作（会话、工作区、工作流、画布、spaces 等）。
- 首次启动数据库为空：首页 / 列表 / 看板显示真实空态与可执行入口。

## 与其他文档的关系

- `docs/RUNTIME-SPEC.md` §6「无虚拟数据」：删除清单与约束。
- `docs/CLEANUP.md`、`docs/CLEANUP-FRONTEND.md`：清理记录与遗留引用审计（历史）。
- `docs/subsystems/29-backend-core.md`：`seed.ts` 无操作说明。
- `docs/subsystems/15-inbox-mywork.md`、`13-canvas.md`、`19-workflows.md`：各域删除演示数据后的真实实现。

## 验证

```bash
rg -n "createSeedBundle|@shared/mock" frontend backend shared --glob '!**/mock/**'
rg -n "demo-data|演示数据|seedEvents" backend/src frontend/src --glob '!**/node_modules/**'
```

- `frontend/src/**`、`backend/src/**` 不再引用 `shared/src/mock` 或 `createSeedBundle`（`shared/src/mock/README.md` 清空说明中只是文字记录）。
- `backend/src/seed.ts` 的 `seedDatabase` 返回 `{ seeded: false, … }`；`backend/src/index.ts` 仅在 `seeded === true` 时打印 seed 汇总。
- 遗留引用审计见 `docs/CLEANUP.md`、`docs/CLEANUP-FRONTEND.md`（历史记录，不表示仍有假数据）。

`tools/audit-coverage.mjs` 的 `DOMAINS` 仍以 S38 `mock-data` 登记本编号，仅影响文档编号/覆盖统计，不代表仓库中仍保留演示数据。

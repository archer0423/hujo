---
name: cord-doc
description: Generate structured documentation for a hujo cord module — design philosophy, usage guide, and caveats. Use when asked to document a cord module, write cord docs, or generate cord documentation.
---

# Cord Documentation Generator

Generate a comprehensive Markdown document for a single hujo cord module (the reusable building blocks under `kernel/cord/`). The document lives under `extensions/hujo/docs/` and follows a fixed three-section structure.

## Input

- `name`: cord module name (e.g. `path-finding`, `fsm`, `lru`)
- `path`: source path relative to `extensions/hujo/kernel/cord/` (e.g. `path-finding`; for a single-file module use `lru.ts`)

## Workflow

1. **Read source**: open every `.ts` file under `<path>` in full — typings, base classes, implementations, helpers, map/factory entry points. Read `kernel/index.ts` to confirm what is publicly exported.
2. **Read siblings and consumers**: read companion classes in the same directory and search imports to understand how the rest of hujo uses the module.
3. **Analyze**: extract the public API surface, types/interfaces, configuration, internal state, algorithms/flow, performance characteristics, edge cases, and caveats.
4. **Write document** to `extensions/hujo/docs/<name>.md` with the structure below.

## Document Structure

### 1. 设计思路 (Design Philosophy)

Detailed, structured prose explaining:

- **定位**: what problem this cord module solves and where it sits in the architecture; state explicitly if it is a standalone utility with no IoC/lifecycle
- **核心抽象**: key classes/interfaces/types and their responsibilities (use a small tree diagram when useful)
- **流程/算法**: main call flow, state machine or algorithm; include a **Mermaid** diagram (` ```mermaid `) when non-trivial
- **数据流**: how inputs enter, transform, and leave the module
- **关键决策**: why the implementation makes certain choices (data structures, tie-breaking, weights, algorithm variants, etc.)
- **依赖关系**: internal dependencies and what depends on the module; note what `kernel/index.ts` exports

### 2. 使用手册 (Usage Guide)

Concise, example-driven:

- **导入**: import from `@hujo/index` (or direct path if not re-exported)
- **配置**: config/options types with a complete example
- **核心 API**: each public class/method/type in a table with signatures and behavior
- **典型场景**: runnable TypeScript snippets covering common and advanced usage
- **扩展方式**: custom subclasses/plugins when the module is designed for extension

### 3. 注意事项 (Caveats)

- Boundary conditions, invalid inputs, and fallback behavior
- Performance, complexity, and memory notes
- Mutation/lifecycle constraints
- Common pitfalls and API/migration caveats

## Rules

- Write in Chinese, matching existing `docs/*.md` style.
- Base every statement on the source code; do not invent APIs.
- Use tables for APIs and fenced `ts` code blocks with realistic examples.
- Keep the three top-level sections and their order fixed: `## 设计思路`, `## 使用手册`, `## 注意事项`.

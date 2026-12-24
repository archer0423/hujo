---
name: knot-doc
description: Generate structured documentation for a hujo knot — design philosophy, usage guide, and caveats. Use when asked to document a knot, write knot docs, or generate knot documentation.
---

# Knot Documentation Generator

Generate a comprehensive Markdown document for a single hujo knot. The document lives under `extensions/hujo/docs/` and follows a fixed three-section structure.

## Input

- `name`: knot name (e.g. `archive`, `timer`, `sound`)
- `path`: source directory relative to `extensions/hujo/kernel/knot/` (e.g. `knot/archive`)

## Workflow

1. **Read source**: open `<path>/<name>.ts` and `<path>/<name>.typings.ts` in full. Also read `../../core/knot.ts` for the base class contract.
2. **Read siblings**: if the knot has companion classes (e.g. `ArchiveDocument` alongside `Archive`), read those too.
3. **Analyze**: extract the public API surface, lifecycle hooks (`_attach`/`_detach`), internal state, options interface, and any `@tip` JSDoc annotations.
4. **Write document** to `extensions/hujo/docs/<name>.md` with the structure below.

## Document Structure

### 1. 设计思路 (Design Philosophy)

Detailed, structured prose explaining:

- **定位**: what problem this knot solves, where it sits in the architecture
- **核心抽象**: key classes/interfaces and their responsibilities
- **生命周期**: attach → create/register → use → detach, with state transitions
- **数据流**: how data enters, transforms, and exits the knot
- **关键决策**: why certain design choices were made (e.g. LIFO pool, immutable options, type-safe fields)
- **依赖关系**: what other knots/skills it depends on, and what depends on it

Include a **Mermaid flowchart** for the lifecycle or data flow when the knot has non-trivial state transitions. Use ` ```mermaid ` fenced blocks.

### 2. 使用手册 (Usage Guide)

Concise, example-driven:

- **注册**: how to register in `bootloader.ts` (or equivalent IOC setup)
- **核心 API**: each public method with a one-line description and a minimal code example
- **配置项**: each option in the Options interface with type, default, and effect
- **典型场景**: 2–3 common usage patterns with complete code snippets

### 3. 注意事项 (Caveats)

Bullet list of pitfalls, edge cases, and gotchas:

- Things that silently fail
- Type constraints that throw
- Lifecycle ordering requirements
- Performance considerations
- Migration/upgrade notes

## Style

- Chinese language, matching the codebase's JSDoc language
- Code examples in TypeScript, using `@hujo/index` imports
- No fluff; every sentence carries information
- Mermaid diagrams for flows, state machines, and class relationships
- Tables for options and API reference

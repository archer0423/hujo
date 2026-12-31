/**
 * 将 .proto 文件解析为 PbSchema（供 PbCodec 注册）
 *
 * 用法：
 *   node scripts/proto-to-schema.mjs <input.proto> [-o output.ts]   # 单文件，缺省输出到 stdout
 *   node scripts/proto-to-schema.mjs <inputDir> [-o outputDir]      # 目录递归扫描，逐个生成 .schemas.ts
 *   node scripts/proto-to-schema.mjs --help
 *
 * 选项：
 *   -o, --output <path>  输出文件（单文件模式）或输出目录（目录模式，缺省为输入目录）
 *   -h, --help           显示帮助
 *
 * 支持：message（含嵌套）、enum、oneof、repeated/optional/required、map（转为 repeated 的
 * { key, value } 消息）、字段选项、跨文件 import、带嵌套花括号的 option 值；
 * 忽略 syntax/package/import 声明/option/reserved/service/rpc/extend。
 * 不支持：循环引用 message（解析时报错）。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Protobuf 标量类型（与 PbType 一致） */
const SCALARS = new Set([
  'int32',
  'int64',
  'uint32',
  'uint64',
  'sint32',
  'sint64',
  'bool',
  'string',
  'bytes',
  'fixed32',
  'sfixed32',
  'float',
  'fixed64',
  'sfixed64',
  'double'
]);

/** 去掉注释（保留字符串字面量） */
function stripComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const quote = c;
      out += c;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') {
          out += text[i];
          i++;
        }
        if (i < text.length) {
          out += text[i];
          i++;
        }
      }
      if (i < text.length) {
        out += text[i];
        i++;
      }
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** 切词：标识符（含限定名）、数字、字符串、符号 */
function tokenize(text) {
  const tokens = [];
  const re = /\.?[A-Za-z_][A-Za-z0-9_.]*|\d+(?:\.\d+)?|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|[{}\[\]();=,<>.:+-]/g;
  let match;
  while ((match = re.exec(text)) !== null) tokens.push(match[0]);
  return tokens;
}

/**
 * 解析 proto 文本为 schema 映射（只包含入口文件定义的顶层 message）
 * @param {string} text proto 文件内容
 * @param {{ file?: string, load?: (path: string) => string }} [options]
 * @returns {Record<string, object[]>} 顶层 message 名 → PbSchema
 */
export function parseProto(text, options = {}) {
  const { file, load = (path) => readFileSync(path, 'utf8') } = options;
  /** @type {Map<string, { name: string, fields: object[] }>} */
  const messages = new Map();
  /** @type {Set<string>} */
  const enums = new Set();
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const topLevel = [];

  function resolveType(typeName, scope, building) {
    if (SCALARS.has(typeName)) return { type: typeName };
    const candidates = [];
    let current = scope;
    while (current !== '') {
      candidates.push(`${current}.${typeName}`);
      const dot = current.lastIndexOf('.');
      current = dot === -1 ? '' : current.slice(0, dot);
    }
    candidates.push(typeName);
    const found = candidates.find((name) => messages.has(name) || enums.has(name));
    if (found === undefined) {
      throw new Error(`Proto 解析失败：未知类型 ${typeName}`);
    }
    if (enums.has(found)) return { type: 'enum' };
    return { type: 'message', message: buildSchema(found, building) };
  }

  function buildSchema(fullName, building) {
    if (building.has(fullName)) {
      throw new Error(`Proto 解析失败：不支持循环引用 message（${fullName}）`);
    }
    building.add(fullName);
    const def = messages.get(fullName);
    const schema = def.fields.map((field) => {
      if (field.label === 'map') {
        const key = resolveType(field.mapKey, fullName, building);
        const value = resolveType(field.mapValue, fullName, building);
        const keyField = { id: 1, name: 'key', type: key.type };
        if (key.message !== undefined) keyField.message = key.message;
        const valueField = { id: 2, name: 'value', type: value.type };
        if (value.message !== undefined) valueField.message = value.message;
        return {
          id: field.id,
          name: field.name,
          type: 'message',
          repeated: true,
          message: [keyField, valueField]
        };
      }
      const resolved = resolveType(field.typeName, fullName, building);
      const out = { id: field.id, name: field.name, type: resolved.type };
      if (resolved.message !== undefined) out.message = resolved.message;
      if (field.label === 'repeated') out.repeated = true;
      return out;
    });
    building.delete(fullName);
    return schema;
  }

  function parseTokens(tokens, fileKey, isRoot) {
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const expect = (value) => {
      const token = next();
      if (token !== value) {
        throw new Error(`Proto 解析失败：期望 ${value}，实际 ${token ?? 'EOF'}`);
      }
    };
    const skipTo = (value) => {
      while (pos < tokens.length) {
        if (next() === value) return;
      }
    };
    const skipBlock = () => {
      skipTo('{');
      let depth = 1;
      while (pos < tokens.length && depth > 0) {
        const token = next();
        if (token === '{') depth++;
        else if (token === '}') depth--;
      }
    };
    /** 跳过一条语句（支持 option 值里的嵌套花括号/方括号，括号内分号不终止） */
    const skipStatement = () => {
      let depth = 0;
      while (pos < tokens.length) {
        const token = peek();
        if (token === '{' || token === '[' || token === '(') {
          depth++;
          next();
        } else if (token === '}' || token === ']' || token === ')') {
          if (depth === 0) return;
          depth--;
          next();
        } else if (token === ';' && depth === 0) {
          next();
          return;
        } else {
          next();
        }
      }
    };
    const skipFieldOptions = () => {
      if (peek() !== '[') return;
      let depth = 0;
      do {
        const token = next();
        if (token === '[' || token === '{' || token === '(') depth++;
        else if (token === ']' || token === '}' || token === ')') depth--;
      } while (depth > 0 && pos < tokens.length);
    };

    function parseEnum(scope) {
      const name = next();
      enums.add(scope === '' ? name : `${scope}.${name}`);
      skipBlock();
    }

    function parseField(def) {
      if (peek() === 'map') {
        next();
        expect('<');
        let mapKey = next();
        expect(',');
        let mapValue = next();
        expect('>');
        if (mapKey === undefined || mapValue === undefined) {
          throw new Error('Proto 解析失败：意外的文件结尾');
        }
        if (mapKey.startsWith('.')) mapKey = mapKey.slice(1);
        if (mapValue.startsWith('.')) mapValue = mapValue.slice(1);
        const name = next();
        expect('=');
        const id = Number(next());
        if (!Number.isInteger(id) || id < 1) {
          throw new Error(`Proto 解析失败：字段号非法（${def.fullName}.${name}）`);
        }
        skipFieldOptions();
        expect(';');
        def.fields.push({ label: 'map', mapKey, mapValue, name, id });
        return;
      }
      let label = '';
      if (peek() === 'repeated' || peek() === 'optional' || peek() === 'required') label = next();
      let typeName = next();
      if (typeName === undefined) throw new Error('Proto 解析失败：意外的文件结尾');
      if (typeName.startsWith('.')) typeName = typeName.slice(1);
      const name = next();
      expect('=');
      const id = Number(next());
      if (!Number.isInteger(id) || id < 1) {
        throw new Error(`Proto 解析失败：字段号非法（${def.fullName}.${name}）`);
      }
      skipFieldOptions();
      expect(';');
      def.fields.push({ label, typeName, name, id });
    }

    function parseOneof(def) {
      next(); // oneof 名
      expect('{');
      while (pos < tokens.length && peek() !== '}') {
        if (peek() === ';') {
          next();
        } else if (peek() === 'option') {
          skipStatement();
        } else {
          parseField(def);
        }
      }
      expect('}');
    }

    function parseMessage(scope) {
      const name = next();
      const fullName = scope === '' ? name : `${scope}.${name}`;
      const def = { fullName, fields: [] };
      messages.set(fullName, def);
      if (scope === '' && isRoot) topLevel.push(fullName);
      expect('{');
      while (pos < tokens.length && peek() !== '}') {
        const token = peek();
        if (token === 'message') {
          next();
          parseMessage(fullName);
        } else if (token === 'enum') {
          next();
          parseEnum(fullName);
        } else if (token === 'oneof') {
          next();
          parseOneof(def);
        } else if (token === 'option' || token === 'reserved' || token === 'extensions') {
          skipStatement();
        } else if (token === 'extend') {
          next();
          skipBlock();
        } else if (token === ';') {
          next();
        } else {
          parseField(def);
        }
      }
      expect('}');
    }

    const loadImport = (importPath) => {
      const base = fileKey === undefined ? process.cwd() : dirname(fileKey);
      const resolved = resolve(base, importPath);
      if (seen.has(resolved)) return;
      seen.add(resolved);
      parseTokens(tokenize(stripComments(load(resolved))), resolved, false);
    };

    while (pos < tokens.length) {
      const token = peek();
      if (token === 'message') {
        next();
        parseMessage('');
      } else if (token === 'enum') {
        next();
        parseEnum('');
      } else if (token === 'import') {
        next();
        if (peek() === 'public' || peek() === 'weak') next();
        const spec = next();
        if (spec === undefined) throw new Error('Proto 解析失败：意外的文件结尾');
        expect(';');
        loadImport(spec.slice(1, -1));
      } else if (token === 'service' || token === 'extend') {
        next();
        skipBlock();
      } else if (token === ';') {
        next();
      } else if (token === '}') {
        next();
      } else {
        skipStatement();
      }
    }
  }

  const rootKey = file === undefined ? undefined : resolve(file);
  if (rootKey !== undefined) seen.add(rootKey);
  parseTokens(tokenize(stripComments(text)), rootKey, true);

  const schemas = {};
  for (const fullName of topLevel) {
    schemas[fullName] = buildSchema(fullName, new Set());
  }
  return schemas;
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

function quote(value) {
  return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function formatValue(value, indent) {
  if (typeof value === 'string') return quote(value);
  if (typeof value !== 'object' || value === null) return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const pad = ' '.repeat(indent);
    const padInner = ' '.repeat(indent + 2);
    const items = value.map((item) => `${padInner}${formatValue(item, indent + 2)}`);
    return `[\n${items.join(',\n')}\n${pad}]`;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) return '{}';
  const inline = keys.every((key) => typeof value[key] !== 'object' || value[key] === null);
  const body = keys.map(
    (key) => `${IDENT.test(key) ? key : quote(key)}: ${formatValue(value[key], indent + 2)}`
  );
  if (inline) return `{ ${body.join(', ')} }`;
  const pad = ' '.repeat(indent);
  const padInner = ' '.repeat(indent + 2);
  return `{\n${body.map((line) => `${padInner}${line}`).join(',\n')}\n${pad}}`;
}

/**
 * 生成 TS 模块代码
 * @param {Record<string, object[]>} schemas
 * @returns {string}
 */
export function renderSchemaModule(schemas) {
  const entries = Object.entries(schemas).map(
    ([name, schema]) => `  ${name}: ${formatValue(schema, 2)}`
  );
  return [
    '// 由 scripts/proto-to-schema.mjs 生成，请勿手工修改',
    "import type { PbSchema } from '@hujo/index';",
    '',
    'export const Schemas: Record<string, PbSchema> = {',
    entries.join(',\n'),
    '};',
    ''
  ].join('\n');
}

/**
 * 转换单个 proto 文件
 * @param {string} input
 * @param {string} [output]
 * @returns {{ code: string, count: number }}
 */
export function convertFile(input, output) {
  const schemas = parseProto(readFileSync(input, 'utf8'), { file: input });
  const code = renderSchemaModule(schemas);
  if (output !== undefined) {
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, code);
  }
  return { code, count: Object.keys(schemas).length };
}

/**
 * 递归扫描目录下的 .proto 并逐个转换，输出同名 .schemas.ts
 * @param {string} inputDir
 * @param {string} [outputDir]
 * @returns {{ input: string, output: string, count: number }[]}
 */
export function convertDirectory(inputDir, outputDir = inputDir) {
  const results = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && extname(entry.name) === '.proto') {
        const rel = relative(inputDir, full);
        const outPath = join(outputDir, rel.replace(/\.proto$/, '.schemas.ts'));
        const { count } = convertFile(full, outPath);
        results.push({ input: full, output: outPath, count });
      }
    }
  };
  walk(inputDir);
  return results;
}

function printUsage() {
  console.log(`用法：
  node scripts/proto-to-schema.mjs <input.proto> [-o output.ts]
  node scripts/proto-to-schema.mjs <inputDir> [-o outputDir]

参数：
  <input.proto>        单个 proto 文件，生成一个 TS 模块（不传 -o 时输出到 stdout）
  <inputDir>           目录，递归扫描 .proto 并逐个生成同名 .schemas.ts（-o 缺省为输入目录）
  -o, --output <path>  输出文件（单文件模式）或输出目录（目录模式）
  -h, --help           显示本帮助

示例：
  node scripts/proto-to-schema.mjs proto/chat.proto -o src/chat.schemas.ts
  node scripts/proto-to-schema.mjs proto/chat.proto
  node scripts/proto-to-schema.mjs proto/ -o src/schemas/

支持：message/enum/oneof/repeated/map/字段选项/跨文件 import/嵌套 option 值；
不支持循环引用 message。`);
}

function main() {
  const args = process.argv.slice(2);
  let input;
  let output;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-o' || args[i] === '--output') {
      output = args[++i];
    } else if (args[i] === '-h' || args[i] === '--help') {
      printUsage();
      return;
    } else {
      input = args[i];
    }
  }
  if (input === undefined) {
    printUsage();
    process.exit(1);
  }
  if (statSync(input).isDirectory()) {
    if (output !== undefined && existsSync(output) && !statSync(output).isDirectory()) {
      throw new Error(`输出路径不是目录：${output}`);
    }
    const results = convertDirectory(input, output ?? input);
    for (const result of results) {
      console.log(`已生成 ${result.output}（${result.count} 个消息）`);
    }
  } else {
    const { code, count } = convertFile(input, output);
    if (output !== undefined) {
      console.log(`已生成 ${output}（${count} 个消息）`);
    } else {
      process.stdout.write(code);
    }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

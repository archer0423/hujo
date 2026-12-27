/**
 * 从 Unicode 官方数据生成字素断点属性区间表
 *
 * 数据来源（Unicode 16.0.0，已随脚本存档于本目录）：
 *   curl -o GraphemeBreakProperty.txt https://www.unicode.org/Public/16.0.0/ucd/auxiliary/GraphemeBreakProperty.txt
 *   curl -o emoji-data.txt https://www.unicode.org/Public/16.0.0/ucd/emoji/emoji-data.txt
 *
 * 说明：
 * - Unicode 15.1 起 GraphemeBreakProperty.txt 直接列出 LV / LVT 属性，全部属性均入表
 * - Extended_Pictographic（GB11 规则所需）单独成表
 * - 表为扁平数组 [start, end, type, start, end, type, ...]，按 start 升序，供二分查找
 *
 * 用法：node scripts/gen-break-data.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));

// 类型编号
const TYPE_IDS = {
  CR: 1,
  LF: 2,
  Control: 3,
  Extend: 4,
  ZWJ: 5,
  Regional_Indicator: 6,
  Prepend: 7,
  SpacingMark: 8,
  L: 9,
  V: 10,
  T: 11,
  LV: 12,
  LVT: 13,
};

/** 解析 UCD 文件中「XXXX..YYYY; Prop」格式的行 */
function parseRanges(file, propFilter) {
  const ranges = [];
  for (const line of readFileSync(join(scriptDir, file), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([0-9A-F]+)(?:\.\.([0-9A-F]+))?\s*;\s*(\w+)/);
    if (!m) continue;
    const [, startHex, endHex, prop] = m;
    if (propFilter && prop !== propFilter) continue;
    const typeId = TYPE_IDS[prop];
    if (typeId === undefined && !propFilter) {
      throw new Error(`GraphemeBreakProperty.txt 含未知属性: ${prop}`);
    }
    if (typeId !== undefined || propFilter) {
      // ExtPict 表内 type 固定为 1（0 保留给查找未命中，见 index.ts 的 lookupType）
      ranges.push([parseInt(startHex, 16), parseInt(endHex ?? startHex, 16), typeId ?? 1]);
    }
  }
  return ranges;
}

/** 排序并合并相邻同类型区间 */
function normalize(ranges) {
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end, type] of ranges) {
    const last = merged[merged.length - 1];
    if (last && last[1] + 1 === start && last[2] === type) {
      last[1] = end;
    } else {
      merged.push([start, end, type]);
    }
  }
  return merged;
}

/** 校验区间升序且互不重叠 */
function assertNoOverlap(ranges, name) {
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i][0] <= ranges[i - 1][1]) {
      throw new Error(`${name} 存在重叠区间: U+${ranges[i - 1][0].toString(16).toUpperCase()} / U+${ranges[i][0].toString(16).toUpperCase()}`);
    }
  }
}

/** 拍平为 [start, end, type, ...] */
function flatten(ranges) {
  return ranges.flatMap(([s, e, t]) => [s, e, t]);
}

/** 生成区间表文本（紧凑：单行数组，无注释） */
function formatTable(name, flat) {
  return `/**
 * 字素断点属性区间表：${name}
 * 由 scripts/gen-break-data.mjs 从 Unicode 16.0.0 官方数据生成，请勿手工修改。
 * 扁平结构 [start, end, type, ...]，按 start 升序。
 */
export const ${name}: readonly number[] = [${flat.join(',')}];
`;
}

const TYPE_NAMES = { 1: 'CR', 2: 'LF', 3: 'Control', 4: 'Extend', 5: 'ZWJ', 6: 'Regional_Indicator', 7: 'Prepend', 8: 'SpacingMark', 9: 'L', 10: 'V', 11: 'T', 12: 'LV', 13: 'LVT' };
const PICT_TYPE_NAMES = { 1: 'Extended_Pictographic' };

const gbp = normalize(parseRanges('GraphemeBreakProperty.txt'));
const extPict = normalize(parseRanges('emoji-data.txt', 'Extended_Pictographic'));

assertNoOverlap(gbp, 'GraphemeBreakProperty');
assertNoOverlap(extPict, 'Extended_Pictographic');

// 码点抽查：防止解析逻辑出错（期望值来自 UAX #29 / UTS #51 的权威定义）
function lookup(flat, cp) {
  let lo = 0;
  let hi = flat.length / 3 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < flat[mid * 3]) hi = mid - 1;
    else if (cp > flat[mid * 3 + 1]) lo = mid + 1;
    else return flat[mid * 3 + 2];
  }
  return -1;
}
const gbpFlat = flatten(gbp);
const pictFlat = flatten(extPict);
const spotChecks = {
  gbp: [
    [0x000d, 1], [0x000a, 2], [0x0000, 3], [0x200d, 5], [0x0300, 4],
    [0x1f1e6, 6], [0x0600, 7], [0x0903, 8], [0x1100, 9], [0x1160, 10], [0x11a8, 11],
    [0xac00, 12], [0xac01, 13], [0xd7a3, 13],
    [0x0061, -1], [0x4e2d, -1], [0x0041, -1],
  ],
  pict: [
    [0x00a9, 1], [0x1f600, 1], [0x2764, 1], [0x0041, -1], [0x4e2d, -1],
  ],
};
for (const [cp, expected] of spotChecks.gbp) {
  if (lookup(gbpFlat, cp) !== expected) throw new Error(`GraphemeBreakProperty 抽查失败: U+${cp.toString(16)}`);
}
for (const [cp, expected] of spotChecks.pict) {
  if (lookup(pictFlat, cp) !== expected) throw new Error(`Extended_Pictographic 抽查失败: U+${cp.toString(16)}`);
}

const output = `/**
 * 字素断点属性数据（Unicode 16.0.0）
 * 由 scripts/gen-break-data.mjs 生成，请勿手工修改。
 * 原始 Unicode 数据存档：scripts/GraphemeBreakProperty.txt, scripts/emoji-data.txt
 */
${formatTable('BREAK_TABLE', gbpFlat)}
${formatTable('EXT_PICT_TABLE', pictFlat)}
`;

writeFileSync(join(scriptDir, 'grapheme-data.ts'), output);

console.log(`BREAK_TABLE:          ${gbp.length} 个区间 / ${gbpFlat.length} 个数字`);
console.log(`EXT_PICT_TABLE:       ${extPict.length} 个区间 / ${pictFlat.length} 个数字`);
const typeCounts = {};
for (let i = 0; i < gbpFlat.length; i += 3) typeCounts[TYPE_NAMES[gbpFlat[i + 2]]] = (typeCounts[TYPE_NAMES[gbpFlat[i + 2]]] ?? 0) + 1;
console.log('各属性区间数:', typeCounts);

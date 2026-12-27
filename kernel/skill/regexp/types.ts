/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

const EXPRESSIONS = {
  /** 正则：数字字符串（仅 0-9，不含符号与小数点） */
  DIGITS: /^\d+$/,
  /** 正则：整数（包括负数） */
  INTEGER: /^-?\d+$/,
  /** 正则：浮点数 */
  FLOAT: /^-?\d+(\.\d+)?$/,
  /** 正则：正整数 */
  POSITIVE_INTEGER: /^[1-9]\d*$/,
  /** 正则：非负整数 */
  NON_NEGATIVE_INTEGER: /^\d+$/
} as const;

/**
 * 校验字符串是否为纯数字（仅 0-9，不含符号与小数点）
 * @param str - 要校验的字符串
 * @returns 是否为纯数字
 */
export function IsDigits(str: string): boolean {
  EXPRESSIONS.DIGITS.lastIndex = 0;
  return EXPRESSIONS.DIGITS.test(str);
}

/**
 * 校验字符串是否为整数
 * @param str - 要校验的字符串
 * @returns 是否为整数
 */
export function IsInteger(str: string): boolean {
  EXPRESSIONS.INTEGER.lastIndex = 0;
  return EXPRESSIONS.INTEGER.test(str);
}

/**
 * 校验字符串是否为浮点数
 * @param str - 要校验的字符串
 * @returns 是否为浮点数
 */
export function IsFloat(str: string): boolean {
  EXPRESSIONS.FLOAT.lastIndex = 0;
  return EXPRESSIONS.FLOAT.test(str);
}

/**
 * 校验字符串是否为正整数
 * @param str - 要校验的字符串
 * @returns 是否为正整数
 */
export function IsPositiveInteger(str: string): boolean {
  EXPRESSIONS.POSITIVE_INTEGER.lastIndex = 0;
  return EXPRESSIONS.POSITIVE_INTEGER.test(str);
}

/**
 * 校验字符串是否为非负整数
 * @param str - 要校验的字符串
 * @returns 是否为非负整数
 */
export function IsNonNegativeInteger(str: string): boolean {
  EXPRESSIONS.NON_NEGATIVE_INTEGER.lastIndex = 0;
  return EXPRESSIONS.NON_NEGATIVE_INTEGER.test(str);
}

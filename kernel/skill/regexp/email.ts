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
  /** 正则：邮箱（含尾锚，杜绝部分匹配放行垃圾后缀） */
  EMAIL: /^[a-zA-Z0-9_-]+@[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)+$/,
  /** 正则：邮箱提取（提取用，需 g 标志） */
  EXTRACT_EMAILS: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
} as const;

/**
 * 提取字符串中的邮箱地址
 * @param str - 要处理的字符串
 * @returns 邮箱地址数组
 */
export function ExtractEmails(str: string): string[] {
  return str.match(EXPRESSIONS.EXTRACT_EMAILS) || [];
}

/**
 * 校验邮箱格式
 * @param email - 邮箱地址
 * @returns 是否为有效的邮箱格式
 */
export function IsEmail(email: string): boolean {
  EXPRESSIONS.EMAIL.lastIndex = 0;
  return EXPRESSIONS.EMAIL.test(email);
}

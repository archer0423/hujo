/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

import { IsInRange } from '../digit';

const EXPRESSIONS = {
  /** 正则：密码 */
  PASSWORD: /^[0-9a-zA-Z@#$]+$/,
  /** 正则：强密码（至少包含大小写字母、数字和特殊字符） */
  STRONG_PASSWORD: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/
} as const;

/**
 * 校验密码格式
 * @param password - 密码
 * @param min - 最小长度，默认6
 * @param max - 最大长度，默认32
 * @returns 是否为有效的密码格式
 */
export function IsPassword(password: string, min: number = 6, max: number = 32): boolean {
  EXPRESSIONS.PASSWORD.lastIndex = 0;
  return EXPRESSIONS.PASSWORD.test(password) && IsInRange(password.length, min, max);
}

/**
 * 校验强密码
 * @param password - 密码
 * @returns 是否为强密码
 */
export function IsStrongPassword(password: string): boolean {
  EXPRESSIONS.STRONG_PASSWORD.lastIndex = 0;
  return EXPRESSIONS.STRONG_PASSWORD.test(password);
}

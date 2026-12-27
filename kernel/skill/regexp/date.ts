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
  /** 正则：日期格式 YYYY-MM-DD（月 01-12、日 01-31，不校验真实历法如 2 月 30 日） */
  DATE: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
  /** 正则：时间格式 HH:MM:SS（小时段允许 1-2 位，如 1:00:00） */
  TIME: /^([01]?[0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/,
  /** 正则：日期时间格式 YYYY-MM-DD HH:MM:SS（月 01-12、日 01-31，不校验真实历法） */
  DATETIME:
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]) ([01]?[0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/
} as const;

/**
 * 校验日期格式 YYYY-MM-DD（月 01-12、日 01-31，不校验真实历法如 2 月 30 日）
 * @param date - 日期字符串
 * @returns 是否为有效的日期格式
 */
export function IsDateForm(date: string): boolean {
  EXPRESSIONS.DATE.lastIndex = 0;
  return EXPRESSIONS.DATE.test(date);
}

/**
 * 校验时间格式 HH:MM:SS
 * @param time - 时间字符串
 * @returns 是否为有效的时间格式
 */
export function IsTimeForm(time: string): boolean {
  EXPRESSIONS.TIME.lastIndex = 0;
  return EXPRESSIONS.TIME.test(time);
}

/**
 * 校验日期时间格式 YYYY-MM-DD HH:MM:SS（月 01-12、日 01-31，不校验真实历法）
 * @param datetime - 日期时间字符串
 * @returns 是否为有效的日期时间格式
 */
export function IsDateTimeForm(datetime: string): boolean {
  EXPRESSIONS.DATETIME.lastIndex = 0;
  return EXPRESSIONS.DATETIME.test(datetime);
}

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
  /** 正则：URL地址 */
  URL: /^(https?|ftp):\/\/[^\s/$.?#].[^\s]*$/i,
  /** 正则：URL 提取（提取用，需 g 标志） */
  EXTRACT_URLS: /https?:\/\/[^\s/$.?#].[^\s]*/gi,
  /** 正则：HTML标签 */
  HTML_TAG: /<[^>]+>/g
} as const;

/**
 * 校验URL地址
 * @param url - URL地址
 * @returns 是否为有效的URL地址
 */
export function IsURLForm(url: string): boolean {
  EXPRESSIONS.URL.lastIndex = 0;
  return EXPRESSIONS.URL.test(url);
}

/**
 * 移除HTML标签
 * @param html - HTML字符串
 * @returns 移除HTML标签后的字符串
 */
export function RemoveHtmlTags(html: string): string {
  return html.replace(EXPRESSIONS.HTML_TAG, '');
}

/**
 * 提取字符串中的URL
 * @param str - 要处理的字符串
 * @returns URL数组
 */
export function ExtractUrls(str: string): string[] {
  return str.match(EXPRESSIONS.EXTRACT_URLS) || [];
}

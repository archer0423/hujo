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
  /** 正则：十六进制颜色值 */
  HEX_COLOR: /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/,
  /** 正则：Base64编码（长度为 4 的倍数，= 仅在尾部） */
  BASE64: /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/,
  /** 正则：版本号 */
  VERSION: /^\d+\.\d+\.\d+$/,
  /** 正则：用户名（字母开头，允许字母数字下划线） */
  USERNAME: /^[a-zA-Z][a-zA-Z0-9_]+$/,
  /** 正则：玩家名称（大小写英文字母+数字+中文+日文） */
  PLAYER_NAME: /^[a-zA-Z0-9\u4e00-\u9fa5\u0800-\u4e00]+$/,
  /** 正则：emoji表情 */
  EMOJI:
    /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu,
  /** 正则：emoji表情（检测用，无 g 标志，避免共享正则 test() 时残留 lastIndex 状态） */
  EMOJI_DETECT:
    /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/u,
  /** 正则：数字提取（提取用，需 g 标志） */
  EXTRACT_NUMBERS: /\d+/g,
  /** 正则：中文字符（提取用，需 g 标志；基本区，不含扩展 A/B） */
  CHINESE: /[\u4e00-\u9fa5]/g,
  /** 正则：中文字符（检测用，无 g 标志，避免共享正则 test() 时残留 lastIndex 状态） */
  CHINESE_DETECT: /[\u4e00-\u9fa5]/,
  /** 正则：纯中文字符 */
  CHINESE_ONLY: /^[\u4e00-\u9fa5]+$/,
  /** 正则：纯英文字符 */
  ENGLISH_ONLY: /^[a-zA-Z]+$/,
  /** 正则：纯小写英文字符 */
  LOWERCASE_ONLY: /^[a-z]+$/,
  /** 正则：纯大写英文字符 */
  UPPERCASE_ONLY: /^[A-Z]+$/,
  /** 正则：文件扩展名 */
  FILE_EXTENSION: /\.[^.]+$/
} as const;

/**
 * 检查字符串是否包含中文字符
 * @param str - 要检查的字符串
 * @returns 是否包含中文字符
 */
export function HasChinese(str: string): boolean {
  EXPRESSIONS.CHINESE_DETECT.lastIndex = 0;
  return EXPRESSIONS.CHINESE_DETECT.test(str);
}

/**
 * 检查字符串是否为纯中文字符
 * @param str - 要检查的字符串
 * @returns 是否为纯中文字符
 */
export function IsChineseOnly(str: string): boolean {
  EXPRESSIONS.CHINESE_ONLY.lastIndex = 0;
  return EXPRESSIONS.CHINESE_ONLY.test(str);
}

/**
 * 检查字符串是否为纯英文字符
 * @param str - 要检查的字符串
 * @returns 是否为纯英文字符
 */
export function IsEnglishOnly(str: string): boolean {
  EXPRESSIONS.ENGLISH_ONLY.lastIndex = 0;
  return EXPRESSIONS.ENGLISH_ONLY.test(str);
}

/**
 * 检查字符串是否为纯英文小写字符
 * @param str - 要检查的字符串
 * @returns 是否为纯英文小写字符
 */
export function IsLowercase(str: string): boolean {
  EXPRESSIONS.LOWERCASE_ONLY.lastIndex = 0;
  return EXPRESSIONS.LOWERCASE_ONLY.test(str);
}

/**
 * 检查字符串是否为纯英文大写字符
 * @param str - 要检查的字符串
 * @returns 是否为纯英文大写字符
 */
export function IsUppercase(str: string): boolean {
  EXPRESSIONS.UPPERCASE_ONLY.lastIndex = 0;
  return EXPRESSIONS.UPPERCASE_ONLY.test(str);
}

/**
 * 校验十六进制颜色值
 * @param color - 颜色值
 * @returns 是否为有效的十六进制颜色值
 */
export function IsHexColor(color: string): boolean {
  EXPRESSIONS.HEX_COLOR.lastIndex = 0;
  return EXPRESSIONS.HEX_COLOR.test(color);
}

/**
 * 校验Base64编码
 * @param base64 - Base64字符串
 * @returns 是否为有效的Base64编码
 */
export function IsBase64(base64: string): boolean {
  EXPRESSIONS.BASE64.lastIndex = 0;
  return EXPRESSIONS.BASE64.test(base64);
}

/**
 * 校验版本号
 * @param version - 版本号
 * @returns 是否为有效的版本号格式
 */
export function IsVersion(version: string): boolean {
  EXPRESSIONS.VERSION.lastIndex = 0;
  return EXPRESSIONS.VERSION.test(version);
}

/**
 * 获取文件扩展名（返回值含点前缀；".gitignore" 这类点开头文件名整体视为扩展名）
 * @param filename - 文件名
 * @returns 文件扩展名，如果没有则返回 null
 */
export function GetFileExtension(filename: string): string | null {
  const match = filename.match(EXPRESSIONS.FILE_EXTENSION);
  return match ? match[0] : null;
}

/**
 * 校验用户名
 * @param username - 用户名
 * @param min - 最短
 * @param max - 最长
 * @returns 是否为有效的用户名
 */
export function IsUsername(username: string, min: number = 6, max: number = 12): boolean {
  EXPRESSIONS.USERNAME.lastIndex = 0;
  return EXPRESSIONS.USERNAME.test(username) && IsInRange(username.length, min, max);
}

/**
 * 校验玩家名称
 * @param playerName - 玩家名称
 * @param min 最短
 * @param max 最长
 * @returns 是否有效的玩家名称
 */
export function IsPlayerName(playerName: string, min: number = 6, max = 14) {
  EXPRESSIONS.PLAYER_NAME.lastIndex = 0;
  return EXPRESSIONS.PLAYER_NAME.test(playerName) && IsInRange(playerName.length, min, max);
}

/**
 * 移除字符串中的emoji表情
 * @param str - 要处理的字符串
 * @returns 移除emoji后的字符串
 */
export function RemoveEmoji(str: string): string {
  return str.replace(EXPRESSIONS.EMOJI, '');
}

/**
 * 检查字符串是否包含emoji表情
 * @param str - 要检查的字符串
 * @returns 是否包含emoji表情
 */
export function HasEmoji(str: string): boolean {
  EXPRESSIONS.EMOJI_DETECT.lastIndex = 0;
  return EXPRESSIONS.EMOJI_DETECT.test(str);
}

/**
 * 提取字符串中的中文字符
 * @param str - 要处理的字符串
 * @returns 中文字符数组
 */
export function ExtractChinese(str: string): string[] {
  return str.match(EXPRESSIONS.CHINESE) || [];
}

/**
 * 提取字符串中的数字
 * @param str - 要处理的字符串
 * @returns 数字字符串数组
 */
export function ExtractNumbers(str: string): string[] {
  return str.match(EXPRESSIONS.EXTRACT_NUMBERS) || [];
}

/**
 * 剔除空白字符
 * @param text 输入文本
 * @param space true 时剔除所有空白（含空格）；false 时仅剔除空格以外的空白（\t\n\r 等）
 */
export function PruneText(text: string, space: boolean = true) {
  return text.replace(space ? /\s+/g : /[^\S ]+/g, '');
}

/**
 * 拆分单词
 * @param text 输入文本
 * @returns 单词列表
 */
export function SplitWords(text: string) {
  if (!text || text.length === 0) {
    return [];
  }

  const result: string[] = [];
  let currentWord = '';

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    // 检查是否为英文字母
    if (IsEnglishOnly(char)) {
      // 如果当前字符是英文字母，添加到当前单词中
      currentWord += char;
    } else {
      // 如果当前字符不是英文字母
      // 1. 先保存之前的英文单词（如果有的话）
      if (currentWord.length > 0) {
        result.push(currentWord);
        currentWord = '';
      }

      // 2. 添加当前非英文字符
      result.push(char);
    }
  }

  // 处理最后一个单词（如果字符串以英文字母结尾）
  if (currentWord.length > 0) {
    result.push(currentWord);
  }

  return result;
}

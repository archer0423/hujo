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
  /** 正则：邮政编码 */
  POSTAL_CODE: /^[1-9]\d{5}$/,
  /** 正则：中国大陆身份证号码（不校验校验码算法） */
  ID_CARD: /^[1-9]\d{5}(18|19|20)\d{2}((0[1-9])|(1[0-2]))(([0-2][1-9])|10|20|30|31)\d{3}[0-9Xx]$/,
  /** 正则：银行卡号（不校验 Luhn 算法） */
  BANK_CARD: /^[1-9]\d{12,19}$/,
  /** 正则：QQ号 */
  QQ: /^[1-9][0-9]{4,10}$/,
  /** 正则：微信号 */
  WECHAT: /^[a-zA-Z][-_a-zA-Z0-9]{5,19}$/,
  /** 正则：车牌号（传统燃油 7 位，不含新能源 8 位） */
  LICENSE_PLATE:
    /^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼使领][A-Z][A-Z0-9]{4}[A-Z0-9挂学警港澳]$/
} as const;

/** GB 11643-1999 加权因子（前 17 位） */
const ID_CARD_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];

/** GB 11643-1999 余数 -> 校验码映射表 */
const ID_CARD_CHECK_CODES = '10X98765432';

/**
 * 校验中国大陆身份证号码
 * @param idCard - 身份证号码
 * @returns 是否为有效的身份证号码
 */
export function IsIDCard(idCard: string): boolean {
  EXPRESSIONS.ID_CARD.lastIndex = 0;
  return EXPRESSIONS.ID_CARD.test(idCard);
}

/**
 * 校验中国大陆身份证号码（格式 + GB 11643-1999 校验码算法）
 * @param idCard - 身份证号码
 * @returns 是否为通过校验码验证的身份证号码
 */
export function IsIDCardStrict(idCard: string): boolean {
  EXPRESSIONS.ID_CARD.lastIndex = 0;
  if (!EXPRESSIONS.ID_CARD.test(idCard)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += Number(idCard[i]) * ID_CARD_WEIGHTS[i];
  }
  return ID_CARD_CHECK_CODES[sum % 11] === idCard[17].toUpperCase();
}

/**
 * 校验银行卡号
 * @param cardNumber - 银行卡号
 * @returns 是否为有效的银行卡号
 */
export function IsBankCard(cardNumber: string): boolean {
  EXPRESSIONS.BANK_CARD.lastIndex = 0;
  return EXPRESSIONS.BANK_CARD.test(cardNumber);
}

/**
 * 校验QQ号
 * @param qq - QQ号
 * @returns 是否为有效的QQ号
 */
export function IsQQ(qq: string): boolean {
  EXPRESSIONS.QQ.lastIndex = 0;
  return EXPRESSIONS.QQ.test(qq);
}

/**
 * 校验微信号
 * @param wechat - 微信号
 * @returns 是否为有效的微信号
 */
export function IsWechat(wechat: string): boolean {
  EXPRESSIONS.WECHAT.lastIndex = 0;
  return EXPRESSIONS.WECHAT.test(wechat);
}

/**
 * 校验车牌号
 * @param licensePlate - 车牌号
 * @returns 是否为有效的车牌号
 */
export function IsCarNO(licensePlate: string): boolean {
  EXPRESSIONS.LICENSE_PLATE.lastIndex = 0;
  return EXPRESSIONS.LICENSE_PLATE.test(licensePlate);
}

/**
 * 校验邮政编码
 * @param postalCode - 邮政编码
 * @returns 是否为有效的邮政编码
 */
export function IsPostalCode(postalCode: string): boolean {
  EXPRESSIONS.POSTAL_CODE.lastIndex = 0;
  return EXPRESSIONS.POSTAL_CODE.test(postalCode);
}

/**
 * 格式化银行卡号
 * @param cardNumber - 银行卡号
 * @returns 格式化后的银行卡号 (xxxx xxxx xxxx xxxx)
 */
export function FmtBankCard(cardNumber: string): string {
  const cleaned = cardNumber.replace(/\D/g, '');
  return cleaned.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/**
 * 脱敏身份证号（非 18 位时返回等长掩码，杜绝静默泄露原文）
 * @param idCard - 身份证号
 * @returns 脱敏后的身份证号
 */
export function MaskIDCard(idCard: string): string {
  if (idCard.length !== 18) {
    return '*'.repeat(idCard.length);
  }
  return `${idCard.slice(0, 6)}********${idCard.slice(14)}`;
}

/**
 * 脱敏银行卡号（不足 9 位数字时返回等长掩码，杜绝静默泄露原文）
 * @param cardNumber - 银行卡号
 * @returns 脱敏后的银行卡号
 */
export function MaskBankCard(cardNumber: string): string {
  const cleaned = cardNumber.replace(/\D/g, '');
  if (cleaned.length < 9) {
    return '*'.repeat(cardNumber.length);
  }
  return `${cleaned.slice(0, 4)}****${cleaned.slice(-4)}`;
}

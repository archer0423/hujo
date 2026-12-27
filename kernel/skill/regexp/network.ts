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
  /** 正则：域名 */
  DOMAIN:
    /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/,
  /** 正则：端口号 */
  PORT: /^([1-9]|[1-9]\d{1,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])$/,
  /** 正则：MAC地址（允许 : 与 - 混合分隔） */
  MAC_ADDRESS: /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/,
  /** 正则：IPv4地址 */
  IPV4: /^((25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(25[0-5]|2[0-4]\d|[01]?\d\d?)$/,
  /** 正则：IPv6地址 */
  IPV6: /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/
} as const;

/**
 * 校验IPv4地址
 * @param ip - IPv4地址
 * @returns 是否为有效的IPv4地址
 */
export function IsIPv4(ip: string): boolean {
  EXPRESSIONS.IPV4.lastIndex = 0;
  return EXPRESSIONS.IPV4.test(ip);
}

/**
 * 校验IPv6地址
 * @param ip - IPv6地址
 * @returns 是否为有效的IPv6地址
 */
export function IsIPv6(ip: string): boolean {
  EXPRESSIONS.IPV6.lastIndex = 0;
  return EXPRESSIONS.IPV6.test(ip);
}

/**
 * 校验MAC地址
 * @param mac - MAC地址
 * @returns 是否为有效的MAC地址
 */
export function IsMacAddress(mac: string): boolean {
  EXPRESSIONS.MAC_ADDRESS.lastIndex = 0;
  return EXPRESSIONS.MAC_ADDRESS.test(mac);
}

/**
 * 校验域名
 * @param domain - 域名
 * @returns 是否为有效的域名
 */
export function IsDomain(domain: string): boolean {
  EXPRESSIONS.DOMAIN.lastIndex = 0;
  return EXPRESSIONS.DOMAIN.test(domain);
}

/**
 * 校验端口号
 * @param port - 端口号
 * @returns 是否为有效的端口号
 */
export function IsPort(port: string): boolean {
  EXPRESSIONS.PORT.lastIndex = 0;
  return EXPRESSIONS.PORT.test(port);
}

/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/** RGB 颜色，各通道范围 0-255 */
export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** RGBA 颜色，各通道范围 0-255 */
export interface RGBA extends RGB {
  a: number;
}

/** HSL 颜色：h ∈ [0, 360)，s/l ∈ [0, 1] */
export interface HSL {
  h: number;
  s: number;
  l: number;
}

/**
 * 解析十六进制色值，支持 #RGB、#RRGGBB（可带或不带 #）
 * @throws 格式非法时抛出错误
 */
export function HexToRgb(hex: string): RGB {
  let value = hex.trim().replace(/^#/, '');

  // 支持缩写形式 #F0A -> #FF00AA
  if (/^[0-9a-fA-F]{3}$/.test(value)) {
    value = value
      .split('')
      .map((c) => c + c)
      .join('');
  }

  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`无效的十六进制色值: "${hex}"`);
  }

  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

/**
 * 解析十六进制色值，支持 #RGBA、#RRGGBBAA（可带或不带 #）
 * @throws 格式非法时抛出错误
 */
export function HexToRgba(hex: string): RGBA {
  let value = hex.trim().replace(/^#/, '');

  // 支持缩写形式 #F0A -> #FF00AA
  if (/^[0-9a-fA-F]{4}$/.test(value)) {
    value = value
      .split('')
      .map((c) => c + c)
      .join('');
  }

  if (!/^[0-9a-fA-F]{8}$/.test(value)) {
    throw new Error(`无效的十六进制色值: "${hex}"`);
  }

  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
    a: parseInt(value.slice(4, 6), 16),
  };
}

/** RGB 转 #RRGGBB（大写） */
export function RgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** RGBA 转 #RRGGBBAA（大写） */
export function RgbaToHex({ r, g, b, a }: RGBA): string {
  const toHex = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}${toHex(a)}`;
}

/** RGB 转 HSL */
export function RgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));

    switch (max) {
      case rn:
        h = 60 * (((gn - bn) / delta) % 6);
        break;
      case gn:
        h = 60 * ((bn - rn) / delta + 2);
        break;
      default: // max === bn
        h = 60 * ((rn - gn) / delta + 4);
    }
  }

  if (h < 0) h += 360;

  return { h, s, l };
}

/** HSL 转 RGB */
export function HslToRgb({ h, s, l }: HSL): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let rgb: [number, number, number];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];

  return {
    r: Math.round((rgb[0] + m) * 255),
    g: Math.round((rgb[1] + m) * 255),
    b: Math.round((rgb[2] + m) * 255),
  };
}

/** 取 HEX 互补色 */
export function ComplementaryHex(hex: string, degrees = 180): string {
  const hsl = RgbToHsl(HexToRgb(hex));
  hsl.h = (((hsl.h + degrees) % 360) + 360) % 360; // 处理负角度
  return RgbToHex(HslToRgb(hsl));
}

/** 分裂互补色：返回主色互补色两侧的颜色（+150° 与 +210°） */
export function SplitComplementaryHex(hex: string): [string, string] {
  return [ComplementaryHex(hex, 150), ComplementaryHex(hex, 210)];
}

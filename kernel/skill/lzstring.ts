/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/

/**
 * LZ-based compression algorithm, version 1.4.5
 */
const LZString = (() => {
  // private property
  const f = String.fromCharCode;
  const keyStrBase64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  const keyStrUriSafe = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';
  const baseReverseDic: Record<string, Record<string, number>> = {};

  function getBaseValue(alphabet: string, character: string) {
    if (!baseReverseDic[alphabet]) {
      baseReverseDic[alphabet] = {};
      for (let i = 0; i < alphabet.length; i++) {
        baseReverseDic[alphabet][alphabet.charAt(i)] = i;
      }
    }
    return baseReverseDic[alphabet][character];
  }

  const mod = {
    compressToBase64: (input: string) => {
      if (input === null) {
        return '';
      }
      const res = mod._compress(input, 6, (a) => keyStrBase64.charAt(a));
      switch (
        res.length % 4 // To produce valid Base64
      ) {
        case 1:
          return `${res}===`;
        case 2:
          return `${res}==`;
        case 3:
          return `${res}=`;
        default: // When could this happen ?
          return res;
      }
    },

    decompressFromBase64: (input: string) => {
      if (input === null) {
        return '';
      }
      if (input === '') {
        return null;
      }
      return mod._decompress(input.length, 32, (index: number) =>
        getBaseValue(keyStrBase64, input.charAt(index))
      );
    },

    compressToUTF16: (input: string) => {
      if (input === null) {
        return '';
      }
      return `${mod._compress(input, 15, (a) => f(a + 32))} `;
    },

    decompressFromUTF16: (compressed: string) => {
      if (compressed === null) {
        return '';
      }
      if (compressed === '') {
        return null;
      }
      return mod._decompress(
        compressed.length,
        16384,
        (index) => compressed.charCodeAt(index) - 32
      );
    },

    //compress into uint8array (UCS-2 big endian format)
    compressToUint8Array: (uncompressed: string) => {
      const compressed = mod.compress(uncompressed);
      const buf = new Uint8Array(compressed.length * 2); // 2 bytes per character

      for (let i = 0, TotalLen = compressed.length; i < TotalLen; i++) {
        const current_value = compressed.charCodeAt(i);
        buf[i * 2] = current_value >>> 8;
        buf[i * 2 + 1] = current_value % 256;
      }
      return buf;
    },

    //decompress from uint8array (UCS-2 big endian format)
    decompressFromUint8Array: (compressed: Uint8Array) => {
      if (compressed === null || compressed === undefined) {
        return mod.decompress(compressed);
      } else {
        // 长度为奇数（传输截断 / 尾部错位）时忽略残字节，避免 new Array(1.5) 抛 RangeError
        const buf = Array.from<number>({ length: Math.floor(compressed.length / 2) }); // 2 bytes per character
        for (let i = 0, TotalLen = buf.length; i < TotalLen; i++) {
          buf[i] = compressed[i * 2] * 256 + compressed[i * 2 + 1];
        }

        const result: string[] = [];
        buf.forEach((c) => {
          result.push(f(c));
        });
        return mod.decompress(result.join(''));
      }
    },

    //compress into a string that is already URI encoded
    compressToEncodedURIComponent: (input: string) => {
      if (input === null) {
        return '';
      }
      return mod._compress(input, 6, (a) => keyStrUriSafe.charAt(a));
    },

    //decompress from an output of compressToEncodedURIComponent
    decompressFromEncodedURIComponent: (input: string) => {
      if (input === null) {
        return '';
      }
      if (input === '') {
        return null;
      }
      input = input.replace(/ /g, '+');
      return mod._decompress(input.length, 32, (index: number) =>
        getBaseValue(keyStrUriSafe, input.charAt(index))
      );
    },

    compress: (uncompressed: string) => mod._compress(uncompressed, 16, (a: number) => f(a)),
    _compress: (
      uncompressed: string,
      bitsPerChar: number,
      getCharFromInt: (index: number) => string
    ) => {
      if (uncompressed === null) {
        return '';
      }

      let i: number,
        value: number,
        context_dictionary: Record<string, number> = {},
        context_dictionaryToCreate: Record<string, boolean> = {},
        context_c = '',
        context_wc = '',
        context_w = '',
        context_enlargeIn = 2, // Compensate for the first entry which should not count
        context_dictSize = 3,
        context_numBits = 2,
        context_data = [],
        context_data_val = 0,
        context_data_position = 0,
        ii: number;

      for (ii = 0; ii < uncompressed.length; ii += 1) {
        context_c = uncompressed.charAt(ii);
        if (!Object.hasOwn(context_dictionary, context_c)) {
          context_dictionary[context_c] = context_dictSize++;
          context_dictionaryToCreate[context_c] = true;
        }

        context_wc = context_w + context_c;
        if (Object.hasOwn(context_dictionary, context_wc)) {
          context_w = context_wc;
        } else {
          if (Object.hasOwn(context_dictionaryToCreate, context_w)) {
            if (context_w.charCodeAt(0) < 256) {
              for (i = 0; i < context_numBits; i++) {
                context_data_val = context_data_val << 1;
                if (context_data_position === bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else {
                  context_data_position++;
                }
              }
              value = context_w.charCodeAt(0);
              for (i = 0; i < 8; i++) {
                context_data_val = (context_data_val << 1) | (value & 1);
                if (context_data_position === bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else {
                  context_data_position++;
                }
                value = value >> 1;
              }
            } else {
              value = 1;
              for (i = 0; i < context_numBits; i++) {
                context_data_val = (context_data_val << 1) | value;
                if (context_data_position === bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else {
                  context_data_position++;
                }
                value = 0;
              }
              value = context_w.charCodeAt(0);
              for (i = 0; i < 16; i++) {
                context_data_val = (context_data_val << 1) | (value & 1);
                if (context_data_position === bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else {
                  context_data_position++;
                }
                value = value >> 1;
              }
            }
            context_enlargeIn--;
            if (context_enlargeIn === 0) {
              context_enlargeIn = 2 ** context_numBits;
              context_numBits++;
            }
            delete context_dictionaryToCreate[context_w];
          } else {
            value = context_dictionary[context_w];
            for (i = 0; i < context_numBits; i++) {
              context_data_val = (context_data_val << 1) | (value & 1);
              if (context_data_position === bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else {
                context_data_position++;
              }
              value = value >> 1;
            }
          }
          context_enlargeIn--;
          if (context_enlargeIn === 0) {
            context_enlargeIn = 2 ** context_numBits;
            context_numBits++;
          }
          // Add wc to the dictionary.
          context_dictionary[context_wc] = context_dictSize++;
          context_w = context_c;
        }
      }

      // Output the code for w.
      if (context_w !== '') {
        if (Object.hasOwn(context_dictionaryToCreate, context_w)) {
          if (context_w.charCodeAt(0) < 256) {
            for (i = 0; i < context_numBits; i++) {
              context_data_val = context_data_val << 1;
              if (context_data_position === bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else {
                context_data_position++;
              }
            }
            value = context_w.charCodeAt(0);
            for (i = 0; i < 8; i++) {
              context_data_val = (context_data_val << 1) | (value & 1);
              if (context_data_position === bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else {
                context_data_position++;
              }
              value = value >> 1;
            }
          } else {
            value = 1;
            for (i = 0; i < context_numBits; i++) {
              context_data_val = (context_data_val << 1) | value;
              if (context_data_position === bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else {
                context_data_position++;
              }
              value = 0;
            }
            value = context_w.charCodeAt(0);
            for (i = 0; i < 16; i++) {
              context_data_val = (context_data_val << 1) | (value & 1);
              if (context_data_position === bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else {
                context_data_position++;
              }
              value = value >> 1;
            }
          }
          context_enlargeIn--;
          if (context_enlargeIn === 0) {
            context_enlargeIn = 2 ** context_numBits;
            context_numBits++;
          }
          delete context_dictionaryToCreate[context_w];
        } else {
          value = context_dictionary[context_w];
          for (i = 0; i < context_numBits; i++) {
            context_data_val = (context_data_val << 1) | (value & 1);
            if (context_data_position === bitsPerChar - 1) {
              context_data_position = 0;
              context_data.push(getCharFromInt(context_data_val));
              context_data_val = 0;
            } else {
              context_data_position++;
            }
            value = value >> 1;
          }
        }
        context_enlargeIn--;
        if (context_enlargeIn === 0) {
          context_enlargeIn = 2 ** context_numBits;
          context_numBits++;
        }
      }

      // Mark the end of the stream
      value = 2;
      for (i = 0; i < context_numBits; i++) {
        context_data_val = (context_data_val << 1) | (value & 1);
        if (context_data_position === bitsPerChar - 1) {
          context_data_position = 0;
          context_data.push(getCharFromInt(context_data_val));
          context_data_val = 0;
        } else {
          context_data_position++;
        }
        value = value >> 1;
      }

      // Flush the last char
      while (true) {
        context_data_val = context_data_val << 1;
        if (context_data_position === bitsPerChar - 1) {
          context_data.push(getCharFromInt(context_data_val));
          break;
        } else {
          context_data_position++;
        }
      }
      return context_data.join('');
    },

    decompress: (compressed: string | null) => {
      if (compressed === null) {
        return '';
      }
      if (compressed === '') {
        return null;
      }
      return mod._decompress(compressed.length, 32768, (index) => compressed.charCodeAt(index));
    },

    _decompress: (length: number, resetValue: number, getNextValue: (index: number) => number) => {
      let dictionary: string[] = [],
        // next,
        enlargeIn = 4,
        dictSize = 4,
        numBits = 3,
        entry = '',
        result: string[] = [],
        i: number,
        w: string,
        bits: number,
        resb: number,
        maxpower: number,
        power: number,
        c: string,
        ci: number,
        data = { val: getNextValue(0), position: resetValue, index: 1 };

      for (i = 0; i < 3; i += 1) {
        dictionary[i] = String(i);
      }

      bits = 0;
      maxpower = 2 ** 2;
      power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) {
          data.position = resetValue;
          data.val = getNextValue(data.index++);
        }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }

      switch (bits) {
        case 0:
          bits = 0;
          maxpower = 2 ** 8;
          power = 1;
          while (power !== maxpower) {
            resb = data.val & data.position;
            data.position >>= 1;
            if (data.position === 0) {
              data.position = resetValue;
              data.val = getNextValue(data.index++);
            }
            bits |= (resb > 0 ? 1 : 0) * power;
            power <<= 1;
          }
          c = f(bits);
          break;
        case 1:
          bits = 0;
          maxpower = 2 ** 16;
          power = 1;
          while (power !== maxpower) {
            resb = data.val & data.position;
            data.position >>= 1;
            if (data.position === 0) {
              data.position = resetValue;
              data.val = getNextValue(data.index++);
            }
            bits |= (resb > 0 ? 1 : 0) * power;
            power <<= 1;
          }
          c = f(bits);
          break;
        case 2:
          return '';
        default:
          // 损坏输入：起始标记读出非法值（如 3）时 c 保持 undefined，
          // 会在后续 w.charAt 处抛 TypeError，此处按解压失败处理返回 null
          return null;
      }
      dictionary[3] = c;
      w = c;
      result.push(c);
      while (true) {
        if (data.index > length) {
          return '';
        }

        bits = 0;
        maxpower = 2 ** numBits;
        power = 1;
        while (power !== maxpower) {
          resb = data.val & data.position;
          data.position >>= 1;
          if (data.position === 0) {
            data.position = resetValue;
            data.val = getNextValue(data.index++);
          }
          bits |= (resb > 0 ? 1 : 0) * power;
          power <<= 1;
        }

        switch ((ci = bits)) {
          case 0:
            bits = 0;
            maxpower = 2 ** 8;
            power = 1;
            while (power !== maxpower) {
              resb = data.val & data.position;
              data.position >>= 1;
              if (data.position === 0) {
                data.position = resetValue;
                data.val = getNextValue(data.index++);
              }
              bits |= (resb > 0 ? 1 : 0) * power;
              power <<= 1;
            }

            dictionary[dictSize++] = f(bits);
            ci = dictSize - 1;
            enlargeIn--;
            break;
          case 1:
            bits = 0;
            maxpower = 2 ** 16;
            power = 1;
            while (power !== maxpower) {
              resb = data.val & data.position;
              data.position >>= 1;
              if (data.position === 0) {
                data.position = resetValue;
                data.val = getNextValue(data.index++);
              }
              bits |= (resb > 0 ? 1 : 0) * power;
              power <<= 1;
            }
            dictionary[dictSize++] = f(bits);
            ci = dictSize - 1;
            enlargeIn--;
            break;
          case 2:
            return result.join('');
        }

        if (enlargeIn === 0) {
          enlargeIn = 2 ** numBits;
          numBits++;
        }

        if (dictionary[ci]) {
          entry = dictionary[ci];
        } else {
          if (ci === dictSize) {
            entry = w + w.charAt(0);
          } else {
            return null;
          }
        }
        result.push(entry);

        // Add w+entry[0] to the dictionary.
        dictionary[dictSize++] = w + entry.charAt(0);
        enlargeIn--;

        w = entry;

        if (enlargeIn === 0) {
          enlargeIn = 2 ** numBits;
          numBits++;
        }
      }
    },
  };
  return mod;
})();

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isUint8Array(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array;
}

/** LZString 接口 */
export const LZ = {
  /** 编码为字符串 */
  Encode(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.compress(data);
    } catch {
      return '';
    }
  },
  /** 编码为 Base64 */
  ToBase64(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.compressToBase64(data);
    } catch {
      return '';
    }
  },
  /** 编码为 URIComponent */
  ToURIComponent(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.compressToEncodedURIComponent(data);
    } catch {
      return '';
    }
  },
  /** 编码为 Uint8Array */
  ToUint8Array(data: string): Uint8Array {
    if (!isString(data)) {
      return new Uint8Array(0);
    }
    try {
      return LZString.compressToUint8Array(data);
    } catch {
      return new Uint8Array(0);
    }
  },
  /** 编码为 UTF16 */
  ToUTF16(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.compressToUTF16(data);
    } catch {
      return '';
    }
  },
  /** 从字符串解码 */
  Decode(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.decompress(data) ?? '';
    } catch {
      return '';
    }
  },
  /** 从 Base64 解码 */
  FromBase64(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.decompressFromBase64(data) ?? '';
    } catch {
      return '';
    }
  },
  /** 从 URIComponent 解码 */
  FromURIComponent(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.decompressFromEncodedURIComponent(data) ?? '';
    } catch {
      return '';
    }
  },
  /** 从 Uint8Array 解码 */
  FromUint8Array(data: Uint8Array): string {
    if (!isUint8Array(data)) {
      return '';
    }
    try {
      return LZString.decompressFromUint8Array(data) ?? '';
    } catch {
      return '';
    }
  },
  /** 从 UTF16 解码 */
  FromUTF16(data: string): string {
    if (!isString(data)) {
      return '';
    }
    try {
      return LZString.decompressFromUTF16(data) ?? '';
    } catch {
      return '';
    }
  },
};

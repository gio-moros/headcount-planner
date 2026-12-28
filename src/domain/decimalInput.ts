import Decimal from 'decimal.js';

/** Keep form and CSV numbers identical after conversion to the stored number format. */
export function isSupportedDecimal(value: string) {
  const number = Number(value);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(number))
    return false;
  if (number === 0) return !/[1-9]/.test(value.split(/e/i)[0]!);
  return new Decimal(value).eq(number);
}

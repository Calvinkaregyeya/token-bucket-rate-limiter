import { parseWindow } from '../window';

describe('parseWindow', () => {
  it('parses each supported unit into seconds', () => {
    expect(parseWindow('1s')).toBe(1);
    expect(parseWindow('30s')).toBe(30);
    expect(parseWindow('5m')).toBe(300);
    expect(parseWindow('1h')).toBe(3600);
    expect(parseWindow('1d')).toBe(86400);
  });

  it('trims surrounding whitespace', () => {
    expect(parseWindow('  1m  ')).toBe(60);
  });

  it('throws on a malformed window', () => {
    expect(() => parseWindow('1x')).toThrow(/Invalid window/);
    expect(() => parseWindow('m')).toThrow(/Invalid window/);
    expect(() => parseWindow('1.5m')).toThrow(/Invalid window/);
    expect(() => parseWindow('')).toThrow(/Invalid window/);
  });

  it('throws on a non-positive value', () => {
    expect(() => parseWindow('0m')).toThrow(/greater than 0/);
  });
});

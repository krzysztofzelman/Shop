import {
  formatMoney,
  grossPrice,
  lineTotal,
  pageTotal,
  parsePriceInput,
  roundMoney,
} from './pricing';

describe('pricing utilities', () => {
  it('keeps the existing net value, gross price and page sum formulas', () => {
    const products = [
      { id: 1, name: 'A', quantity: 2, price: 10.5 },
      { id: 2, name: 'B', quantity: 3, price: 4.25 },
    ];

    expect(lineTotal(products[0])).toBe(21);
    expect(grossPrice(10.5)).toBe(12.92);
    expect(pageTotal(products)).toBe(33.75);
    expect(roundMoney(10.5 * 1.23)).toBe(12.92);
  });

  it('formats money for Polish and English', () => {
    expect(formatMoney(1234.5, 'pl')).toContain('zł');
    expect(formatMoney(1234.5, 'pl')).toContain('1');
    expect(formatMoney(1234.5, 'en')).toContain('PLN');
    expect(formatMoney(12.5, 'pl')).toBe('12,50 zł');
    expect(formatMoney(12.5, 'en')).toBe('12.50 PLN');
  });

  it('parses prices with a comma or a dot', () => {
    expect(parsePriceInput('12,50')).toBe(12.5);
    expect(parsePriceInput(' 12.50 ')).toBe(12.5);
    expect(parsePriceInput('12')).toBe(12);
    expect(parsePriceInput(',5')).toBe(0.5);
    expect(parsePriceInput('abc')).toBeNull();
    expect(parsePriceInput('12,5,5')).toBeNull();
    expect(parsePriceInput('')).toBeNull();
    expect(parsePriceInput('-5')).toBeNull();
  });
});

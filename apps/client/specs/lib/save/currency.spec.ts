import { describe, expect, it } from 'vite-plus/test'
import {
  currencyName,
  currencySymbol,
  currencyOptions,
  exactMoneyText,
  moneyText,
} from '#lib/save/currency.ts'

describe('moneyText', () => {
  it('writes a whole amount with the currency’s symbol, grouped in thousands', () => {
    expect(moneyText(85000, 'GBP')).toBe('£85,000')
    expect(moneyText(9500, 'EUR')).toBe('€9,500')
    expect(moneyText(1300000, 'USD')).toBe('$1,300,000')
  })

  it('rounds to the nearest whole amount, as the wage figures always have', () => {
    expect(moneyText(1000 / 52, 'GBP')).toBe('£19')
    expect(moneyText(2.5, 'GBP')).toBe('£3')
  })
})

describe('exactMoneyText', () => {
  it('keeps the pence, so two stored amounts never read the same', () => {
    expect(exactMoneyText(9500.4, 'GBP')).toBe('£9,500.40')
    expect(exactMoneyText(9500, 'GBP')).toBe('£9,500')
  })
})

describe('currencySymbol', () => {
  it('gives the symbol a money input shows beside its figure', () => {
    expect(currencySymbol('GBP')).toBe('£')
    expect(currencySymbol('EUR')).toBe('€')
    expect(currencySymbol('ISK')).toBe('kr')
  })
})

describe('currencyOptions', () => {
  it('labels each currency with its code and symbol, as Figma does', () => {
    expect(currencyOptions('GBP')).toContainEqual({ key: 'GBP', label: 'GBP (£)' })
  })

  it('keeps a save’s currency that the list doesn’t carry', () => {
    const options = currencyOptions('ISK')
    expect(options).toContainEqual({ key: 'ISK', label: 'ISK (kr)' })
    expect(options.filter((o) => o.key === 'ISK')).toHaveLength(1)
    expect(currencyOptions('GBP').filter((o) => o.key === 'GBP')).toHaveLength(1)
  })
})

describe('currencyName', () => {
  it('names the currency in words, for the wage field’s hint', () => {
    expect(currencyName('GBP')).toBe('British pounds')
    expect(currencyName('EUR')).toBe('euros')
  })
})

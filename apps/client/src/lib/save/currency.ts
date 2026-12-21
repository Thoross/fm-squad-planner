// The save's display currency (glossary: Display currency): presentational
// only, so it labels FM's figures and never converts them.

// shortcut: a hand-picked list of currencies FM players commonly choose; widen
// it, or make the select searchable, if someone asks for one that's missing.
const CURRENCIES = [
  'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP', 'INR',
  'JPY', 'KRW', 'MXN', 'NOK', 'PLN', 'RUB', 'SEK', 'TRY', 'USD', 'ZAR',
] // prettier-ignore

/** A currency's formatter, with `pence` decimal places. */
const money = (currency: string, pence: number) =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: pence,
    maximumFractionDigits: pence,
  })

const currencyPart = (format: Intl.NumberFormat) =>
  format.formatToParts(2).find((part) => part.type === 'currency')!.value

/** An amount, rounded to a whole one, with its symbol: `£85,000`. */
export function moneyText(amount: number, currency: string): string {
  return money(currency, 0).format(Math.round(amount))
}

/** An amount as stored, pence and all, with its symbol: `£9,500.40`. */
export function exactMoneyText(amount: number, currency: string): string {
  return money(currency, Number.isInteger(amount) ? 0 : 2).format(amount)
}

/** The currency's symbol, for a money input's addon: `£`, `€`. */
export function currencySymbol(currency: string): string {
  return currencyPart(money(currency, 0))
}

/** The currency in words, as an amount of it reads: `British pounds`, `euros`. */
export function currencyName(currency: string): string {
  return currencyPart(
    new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'name' }),
  )
}

/** The Currency select's options, `GBP (£)`, always with the save's own. */
export function currencyOptions(current: string): { key: string; label: string }[] {
  const codes = CURRENCIES.includes(current) ? CURRENCIES : [...CURRENCIES, current].sort()
  return codes.map((code) => ({ key: code, label: `${code} (${currencySymbol(code)})` }))
}

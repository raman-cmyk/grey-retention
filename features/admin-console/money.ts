/** Preserve micro-dollar precision, including amounts below a cent. */
export function dollars(micro: number) {
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6
  }).format(micro / 1_000_000)
}

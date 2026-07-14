import { D, type Decimal } from '@core/decimal.js'

/**
 * IOF sobre resgate de renda fixa — Decreto 6.306/2007, Anexo I.
 *
 * O índice é o número de dias CORRIDOS entre a aplicação e o resgate; o valor é a
 * fração do RENDIMENTO retida (nunca do principal). A partir do 30º dia é zero.
 *
 * Percentuais oficiais: 96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53,
 * 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3, 0.
 */
const PERCENTUAIS: readonly number[] = [
  96, 93, 90, 86, 83, 80, 76, 73, 70, 66,
  63, 60, 56, 53, 50, 46, 43, 40, 36, 33,
  30, 26, 23, 20, 16, 13, 10, 6, 3, 0,
]

export const TABELA_IOF_30D: Readonly<Record<number, Decimal>> = Object.freeze(
  Object.fromEntries(PERCENTUAIS.map((p, i) => [i + 1, D(p).div(100)])),
)

/** Fração do rendimento retida a título de IOF. Zero a partir de 30 dias corridos. */
export function aliquotaIOF(diasCorridos: number): Decimal {
  if (diasCorridos >= 30 || diasCorridos < 1) return D(0)
  return TABELA_IOF_30D[diasCorridos] ?? D(0)
}

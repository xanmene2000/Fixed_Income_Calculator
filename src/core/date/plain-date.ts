/**
 * Data de calendário sem hora e sem fuso.
 *
 * `Date` nativo é hostil a este domínio: `new Date('2026-01-01')` é meia-noite UTC,
 * que em GMT-3 é 31/12/2025. Um erro de um dia aqui contamina a contagem de dias
 * úteis e, por consequência, todo produto do motor.
 */
export interface PlainDate {
  readonly y: number
  readonly m: number // 1..12
  readonly d: number // 1..31
}

export class DataInvalidaError extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'DataInvalidaError'
  }
}

export const isBissexto = (y: number): boolean =>
  (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

const DIAS_NO_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

export const diasNoMes = (y: number, m: number): number =>
  m === 2 && isBissexto(y) ? 29 : DIAS_NO_MES[m - 1]!

export function pd(y: number, m: number, d: number): PlainDate {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    throw new DataInvalidaError(`Data com componente não inteiro: ${y}-${m}-${d}`)
  }
  if (m < 1 || m > 12) throw new DataInvalidaError(`Mês fora de 1..12: ${m}`)
  if (d < 1 || d > diasNoMes(y, m)) {
    throw new DataInvalidaError(`Dia inválido para ${y}-${m}: ${d}`)
  }
  return { y, m, d }
}

/** Dias desde 1970-01-01. Algoritmo civil de Howard Hinnant (proléptico gregoriano). */
export function toEpochDay(date: PlainDate): number {
  const { y, m, d } = date
  const yy = m <= 2 ? y - 1 : y
  const era = Math.floor(yy / 400)
  const yoe = yy - era * 400 // [0, 399]
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1 // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy // [0, 146096]
  return era * 146097 + doe - 719468
}

/** Inversa de `toEpochDay`. */
export function fromEpochDay(epochDay: number): PlainDate {
  const z = epochDay + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097 // [0, 146096]
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)) // [0, 365]
  const mp = Math.floor((5 * doy + 2) / 153) // [0, 11]
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1 // [1, 31]
  const m = mp + (mp < 10 ? 3 : -9) // [1, 12]
  return { y: m <= 2 ? y + 1 : y, m, d }
}

export const compare = (a: PlainDate, b: PlainDate): number => toEpochDay(a) - toEpochDay(b)
export const igual = (a: PlainDate, b: PlainDate): boolean => compare(a, b) === 0
export const antes = (a: PlainDate, b: PlainDate): boolean => compare(a, b) < 0
export const depois = (a: PlainDate, b: PlainDate): boolean => compare(a, b) > 0
export const min = (a: PlainDate, b: PlainDate): PlainDate => (antes(a, b) ? a : b)
export const max = (a: PlainDate, b: PlainDate): PlainDate => (depois(a, b) ? a : b)

export const addDays = (date: PlainDate, n: number): PlainDate =>
  fromEpochDay(toEpochDay(date) + n)

/** Dias corridos em [inicio, fim). Base do IOF e da tabela regressiva de IR. */
export const diasCorridos = (inicio: PlainDate, fim: PlainDate): number =>
  toEpochDay(fim) - toEpochDay(inicio)

/**
 * Soma meses grampeando o dia ao último dia do mês de destino:
 * 31/01 + 1 mês = 28/02. Não confundir com o aniversário da poupança, que tem
 * regra própria (29/30/31 → dia 1º do mês seguinte) — ver products/poupanca.ts.
 */
export function addMonths(date: PlainDate, n: number): PlainDate {
  const total = date.y * 12 + (date.m - 1) + n
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  return { y, m, d: Math.min(date.d, diasNoMes(y, m)) }
}

/** 0 = domingo … 6 = sábado. */
export const diaDaSemana = (date: PlainDate): number => {
  const n = (toEpochDay(date) + 4) % 7 // 1970-01-01 foi quinta-feira
  return n < 0 ? n + 7 : n
}

export const isFimDeSemana = (date: PlainDate): boolean => {
  const dow = diaDaSemana(date)
  return dow === 0 || dow === 6
}

/** ISO `yyyy-mm-dd`. Formato de trânsito; a exibição em pt-BR é da camada de app. */
export const toISO = (date: PlainDate): string =>
  `${String(date.y).padStart(4, '0')}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`

export function fromISO(iso: string): PlainDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) throw new DataInvalidaError(`Esperado yyyy-mm-dd, recebido: ${iso}`)
  return pd(Number(match[1]), Number(match[2]), Number(match[3]))
}

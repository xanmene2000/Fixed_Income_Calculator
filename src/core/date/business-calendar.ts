import {
  fromEpochDay,
  isFimDeSemana,
  pd,
  toEpochDay,
  toISO,
  type PlainDate,
} from './plain-date.js'
import { feriadosNoIntervalo, type Feriado } from './holidays-anbima.js'

export class ForaDoCalendarioError extends Error {
  constructor(data: PlainDate, minData: PlainDate, maxData: PlainDate) {
    super(
      `Data ${toISO(data)} fora do calendário (${toISO(minData)} a ${toISO(maxData)}). ` +
        `Amplie o intervalo em criarCalendarioANBIMA().`,
    )
    this.name = 'ForaDoCalendarioError'
  }
}

export interface BusinessCalendar {
  readonly id: string
  readonly minData: PlainDate
  readonly maxData: PlainDate
  isFeriado(d: PlainDate): boolean
  nomeFeriado(d: PlainDate): string | undefined
  isDiaUtil(d: PlainDate): boolean
  /** Dias úteis em [inicio, fim): inclui o início, exclui o fim. */
  contarDiasUteis(inicio: PlainDate, fim: PlainDate): number
  proximoDiaUtil(d: PlainDate): PlainDate
  diaUtilAnterior(d: PlainDate): PlainDate
  somarDiasUteis(d: PlainDate, n: number): PlainDate
  ultimoDiaUtilDoMes(ano: number, mes: number): PlainDate
  diasUteisEntre(inicio: PlainDate, fim: PlainDate): PlainDate[]
}

const ANO_MIN_PADRAO = 1997 // início do Plano Real consolidado; cobre qualquer histórico útil
const ANO_MAX_PADRAO = 2100 // além de qualquer vencimento negociável

/**
 * Calendário de dias úteis ANBIMA.
 *
 * Pré-computa um bitmap de dias úteis mais uma soma de prefixos, de modo que
 * `contarDiasUteis` é O(1) em vez de iterar dia a dia. Um título de 30 anos tem
 * ~7.500 dias úteis e o motor conta esse intervalo muitas vezes por simulação
 * (uma vez por fluxo de cupom); iterar sairia caro sem necessidade.
 *
 * Custo de memória: ~1 byte + 4 bytes por dia de calendário ≈ 190 KB para 1997–2100.
 */
export function criarCalendarioANBIMA(
  anoMin: number = ANO_MIN_PADRAO,
  anoMax: number = ANO_MAX_PADRAO,
): BusinessCalendar {
  const minData = pd(anoMin, 1, 1)
  const maxData = pd(anoMax, 12, 31)
  const base = toEpochDay(minData)
  const total = toEpochDay(maxData) - base + 1

  const feriados: Feriado[] = feriadosNoIntervalo(anoMin, anoMax)
  const nomePorEpoch = new Map<number, string>()
  for (const f of feriados) nomePorEpoch.set(toEpochDay(f.data), f.nome)

  // util[i] = 1 se o dia é útil
  const util = new Uint8Array(total)
  // prefixo[i] = quantidade de dias úteis em [base, base+i)  -> prefixo[0] = 0
  const prefixo = new Int32Array(total + 1)

  for (let i = 0; i < total; i++) {
    const data = fromEpochDay(base + i)
    const ehUtil = !isFimDeSemana(data) && !nomePorEpoch.has(base + i)
    util[i] = ehUtil ? 1 : 0
    prefixo[i + 1] = prefixo[i]! + util[i]!
  }

  const idx = (d: PlainDate): number => {
    const i = toEpochDay(d) - base
    if (i < 0 || i >= total) throw new ForaDoCalendarioError(d, minData, maxData)
    return i
  }

  /** Índice para a soma de prefixos, permitindo o limite superior exclusivo em maxData+1. */
  const idxPrefixo = (d: PlainDate): number => {
    const i = toEpochDay(d) - base
    if (i < 0 || i > total) throw new ForaDoCalendarioError(d, minData, maxData)
    return i
  }

  const isDiaUtil = (d: PlainDate): boolean => util[idx(d)] === 1

  return {
    id: `ANBIMA_BR_${anoMin}_${anoMax}`,
    minData,
    maxData,

    isFeriado: (d) => {
      idx(d) // valida o intervalo
      return nomePorEpoch.has(toEpochDay(d))
    },

    nomeFeriado: (d) => {
      idx(d)
      return nomePorEpoch.get(toEpochDay(d))
    },

    isDiaUtil,

    contarDiasUteis: (inicio, fim) => {
      const a = idxPrefixo(inicio)
      const b = idxPrefixo(fim)
      // Intervalo invertido devolve negativo em vez de lançar: quem chama pode
      // estar medindo uma data de venda anterior à compra, e o sinal é a resposta.
      return prefixo[b]! - prefixo[a]!
    },

    proximoDiaUtil: (d) => {
      let i = idx(d)
      while (i < total && util[i] !== 1) i++
      if (i >= total) throw new ForaDoCalendarioError(fromEpochDay(base + i), minData, maxData)
      return fromEpochDay(base + i)
    },

    diaUtilAnterior: (d) => {
      let i = idx(d)
      while (i >= 0 && util[i] !== 1) i--
      if (i < 0) throw new ForaDoCalendarioError(fromEpochDay(base + i), minData, maxData)
      return fromEpochDay(base + i)
    },

    somarDiasUteis: (d, n) => {
      let i = idx(d)
      if (n === 0) return fromEpochDay(base + i)
      const passo = n > 0 ? 1 : -1
      let restantes = Math.abs(n)
      while (restantes > 0) {
        i += passo
        if (i < 0 || i >= total) {
          throw new ForaDoCalendarioError(fromEpochDay(base + i), minData, maxData)
        }
        if (util[i] === 1) restantes--
      }
      return fromEpochDay(base + i)
    },

    ultimoDiaUtilDoMes: (ano, mes) => {
      const primeiroDoMesSeguinte = mes === 12 ? pd(ano + 1, 1, 1) : pd(ano, mes + 1, 1)
      let i = idx(primeiroDoMesSeguinte) - 1
      while (i >= 0 && util[i] !== 1) i--
      if (i < 0) throw new ForaDoCalendarioError(pd(ano, mes, 1), minData, maxData)
      return fromEpochDay(base + i)
    },

    diasUteisEntre: (inicio, fim) => {
      const a = idx(inicio)
      const b = idxPrefixo(fim)
      const out: PlainDate[] = []
      for (let i = a; i < b; i++) if (util[i] === 1) out.push(fromEpochDay(base + i))
      return out
    },
  }
}

/** Instância compartilhada. O calendário é imutável, então uma só basta. */
let padrao: BusinessCalendar | undefined
export const calendarioPadrao = (): BusinessCalendar => (padrao ??= criarCalendarioANBIMA())

import type { Decimal } from '@core/decimal.js'
import { toISO, type PlainDate } from '@core/date/plain-date.js'
import {
  DadoDeMercadoIndisponivelError,
  type Cotacao,
  type MarketData,
  type Procedencia,
} from './types.js'

/** Série diária/mensal indexada por ISO. */
export type SerieObservada = ReadonlyMap<string, Decimal>

export interface ConfigMarketData {
  readonly cdi?: SerieObservada
  readonly selicOver?: SerieObservada
  readonly metaSelic?: SerieObservada
  /** Chave = primeiro dia do mês em ISO, ex.: '2026-07-01'. */
  readonly ipcaMensal?: SerieObservada
  /** Chave = data-base do período em ISO. A TR é diária, não mensal — ver MarketData. */
  readonly trPorDataBase?: SerieObservada
  /**
   * Valores usados quando não há observação para a data.
   *
   * Toda simulação pós-fixada para o futuro é projeção, mesmo com CDI de hoje:
   * assume-se a taxa constante. Por isso a procedência sai como PROJETADO e o
   * aviso sobe até o resultado — o usuário não pode descobrir isso depois.
   */
  readonly projecao?: {
    readonly cdi?: Decimal
    readonly selicOver?: Decimal
    readonly metaSelic?: Decimal
    readonly ipcaMensal?: Decimal
    readonly tr?: Decimal
  }
  readonly procedenciaObservada?: Procedencia
}

const chaveMes = (d: PlainDate): string => toISO({ y: d.y, m: d.m, d: 1 })

/**
 * MarketData a partir de séries em memória.
 *
 * Sem rede, sem cache, sem relógio: o motor recebe os números prontos. Toda a
 * complexidade de buscar no BCB e degradar para snapshot vive na camada de app.
 */
export function criarMarketData(cfg: ConfigMarketData): MarketData {
  const procObs: Procedencia = cfg.procedenciaObservada ?? 'BCB'

  const buscar = (
    nome: string,
    serie: SerieObservada | undefined,
    chave: string,
    projetado: Decimal | undefined,
    data: PlainDate,
  ): Cotacao => {
    const observado = serie?.get(chave)
    if (observado !== undefined) {
      return { valor: observado, dataReferencia: data, procedencia: procObs }
    }
    if (projetado !== undefined) {
      return { valor: projetado, dataReferencia: data, procedencia: 'PROJETADO' }
    }
    throw new DadoDeMercadoIndisponivelError(nome, chave)
  }

  return {
    cdiEm: (d) => buscar('CDI', cfg.cdi, toISO(d), cfg.projecao?.cdi, d),
    selicOverEm: (d) => buscar('Selic over', cfg.selicOver, toISO(d), cfg.projecao?.selicOver, d),
    metaSelicEm: (d) => buscar('Meta Selic', cfg.metaSelic, toISO(d), cfg.projecao?.metaSelic, d),
    ipcaDoMes: (d) => buscar('IPCA', cfg.ipcaMensal, chaveMes(d), cfg.projecao?.ipcaMensal, d),
    // Indexada pela data-base do período, não pelo mês: a TR de 12/07 vale até 12/08.
    trDoPeriodo: (d) => buscar('TR', cfg.trPorDataBase, toISO(d), cfg.projecao?.tr, d),
  }
}

/**
 * Atalho para o caso mais comum: taxas constantes.
 *
 * Serve tanto para teste quanto para a simulação real — na prática, projetar o CDI
 * para dois anos é exatamente assumir que ele fica onde está.
 */
export function marketDataConstante(taxas: {
  cdi?: Decimal
  selicOver?: Decimal
  metaSelic?: Decimal
  ipcaMensal?: Decimal
  tr?: Decimal
}): MarketData {
  return criarMarketData({ projecao: taxas })
}

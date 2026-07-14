import { D, type Decimal } from '@core/decimal.js'
import { pd, toISO, type PlainDate } from '@core/date/plain-date.js'

export interface PontoSGS {
  readonly data: PlainDate
  /** Presente só na TR (série 226): o período vai de `data` até `dataFim`. */
  readonly dataFim?: PlainDate
  /** Já convertido para FRAÇÃO: a API devolve "14.15" e aqui vira 0,1415. */
  readonly valor: Decimal
}

export class SGSIndisponivelError extends Error {
  constructor(serie: number, causa: string) {
    super(`Série ${serie} do BCB indisponível: ${causa}`)
    this.name = 'SGSIndisponivelError'
  }
}

const URL_BASE = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs'

const parseDataBR = (s: string): PlainDate => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s)
  if (!m) throw new Error(`Data fora do formato dd/mm/aaaa: ${s}`)
  return pd(Number(m[3]), Number(m[2]), Number(m[1]))
}

/**
 * Valida a resposta da SGS.
 *
 * Não é paranoia: a API do BCB responde **HTML de erro com status 200** quando está
 * instável. Sem esta checagem, o `JSON.parse` explode com uma mensagem que não diz
 * nada, ou pior — um objeto inesperado vira `NaN` no meio de um cálculo de dinheiro.
 */
function validarResposta(bruto: unknown, serie: number): Array<{ data: string; dataFim?: string; valor: string }> {
  if (!Array.isArray(bruto)) {
    throw new SGSIndisponivelError(serie, 'resposta não é uma lista (a API costuma devolver HTML com status 200)')
  }
  for (const item of bruto) {
    if (
      typeof item !== 'object' || item === null ||
      typeof (item as Record<string, unknown>)['data'] !== 'string' ||
      typeof (item as Record<string, unknown>)['valor'] !== 'string'
    ) {
      throw new SGSIndisponivelError(serie, `item fora do formato esperado: ${JSON.stringify(item)}`)
    }
  }
  return bruto as Array<{ data: string; dataFim?: string; valor: string }>
}

export interface OpcoesSGS {
  readonly ultimos?: number
  readonly timeoutMs?: number
  readonly fetchImpl?: typeof fetch
}

/**
 * Busca uma série do SGS e devolve os valores já em FRAÇÃO.
 *
 * A conversão por 100 acontece aqui, na borda: do ponto de entrada para dentro, o
 * motor só conhece fração. É a convenção travada por type-test.
 */
export async function buscarSerieSGS(serie: number, opcoes: OpcoesSGS = {}): Promise<PontoSGS[]> {
  const { ultimos = 1, timeoutMs = 4000, fetchImpl = fetch } = opcoes
  const url = `${URL_BASE}.${serie}/dados/ultimos/${ultimos}?formato=json`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const resp = await fetchImpl(url, { signal: controller.signal })
    if (!resp.ok) throw new SGSIndisponivelError(serie, `HTTP ${resp.status}`)

    const texto = await resp.text()
    let bruto: unknown
    try {
      bruto = JSON.parse(texto)
    } catch {
      throw new SGSIndisponivelError(serie, `resposta não é JSON: ${texto.slice(0, 80)}`)
    }

    return validarResposta(bruto, serie).map((item) => ({
      data: parseDataBR(item.data),
      ...(item.dataFim !== undefined ? { dataFim: parseDataBR(item.dataFim) } : {}),
      valor: D(item.valor).div(100),
    }))
  } catch (e) {
    if (e instanceof SGSIndisponivelError) throw e
    // Um erro de rede no browser é indistinguível de "BCB fora do ar": respostas de
    // erro da SGS costumam vir sem headers de CORS, e o browser só reporta
    // "network error". Por isso o app trata os dois como o mesmo caminho.
    throw new SGSIndisponivelError(serie, e instanceof Error ? e.message : String(e))
  } finally {
    clearTimeout(timer)
  }
}

/** Converte uma série em Map ISO -> valor, para alimentar o MarketData. */
export const paraSerieObservada = (pontos: readonly PontoSGS[]): Map<string, Decimal> =>
  new Map(pontos.map((p) => [toISO(p.data), p.valor]))

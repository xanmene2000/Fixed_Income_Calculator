import { useEffect, useMemo, useState } from 'react'
import { D } from '@core/decimal.js'
import { marketDataConstante } from '@market/market-data.js'
import { buscarSerieSGS } from '@market/providers/sgs-client.js'
import { SERIES_SGS, type MarketData } from '@market/types.js'
import { SNAPSHOT_MERCADO, SNAPSHOT_GERADO_EM } from '@market/providers/snapshot.gerado.js'

export type FonteDado = 'BCB' | 'CACHE' | 'SNAPSHOT'

export interface Indicador {
  readonly valor: string
  readonly dataReferencia: string
  readonly fonte: FonteDado
}

export interface EstadoMercado {
  readonly market: MarketData
  readonly indicadores: {
    readonly cdi: Indicador
    readonly metaSelic: Indicador
    readonly ipca: Indicador
  }
  readonly carregando: boolean
  /** true quando NENHUMA série veio do BCB nesta sessão. */
  readonly offline: boolean
  readonly recarregar: () => void
}

const CHAVE_CACHE = 'calc-rf:mercado:v1'
const TTL_TAXAS_MS = 6 * 60 * 60 * 1000 // Copom não muda intradiário

interface Cache {
  readonly gravadoEm: number
  readonly cdi: string
  readonly metaSelic: string
  readonly selicOver: string
  readonly ipca: string
  readonly tr: string
  readonly dataCdi: string
  readonly dataMetaSelic: string
  readonly dataIpca: string
}

function lerCache(): Cache | null {
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE)
    if (bruto === null) return null
    const c = JSON.parse(bruto) as Cache
    if (Date.now() - c.gravadoEm > TTL_TAXAS_MS) return null
    return c
  } catch {
    return null // cache corrompido nunca deve derrubar o app
  }
}

const gravarCache = (c: Cache): void => {
  try {
    localStorage.setItem(CHAVE_CACHE, JSON.stringify(c))
  } catch {
    // Modo anônimo / storage cheio: seguir sem cache é perfeitamente aceitável.
  }
}

/**
 * Dados de mercado com degradação em cascata.
 *
 * cache (TTL) -> BCB -> snapshot do build.
 *
 * O app funciona 100% SEM rede, e isso é projeto, não sorte: a API do BCB cai com
 * frequência, responde HTML com status 200, e suas respostas de erro costumam vir sem
 * headers de CORS — no browser, "BCB fora do ar" e "usuário offline" são
 * indistinguíveis. Tratamos os dois como o mesmo caminho.
 *
 * O snapshot é o que torna isso viável num site estático: gerado no build (em Node,
 * sem CORS) e commitado, então o piso não é um número chumbado de anos atrás — é o
 * dado do último deploy.
 */
export function useMarketData(): EstadoMercado {
  const [dados, setDados] = useState<Cache | null>(() => lerCache())
  const [fonte, setFonte] = useState<FonteDado>(() => (lerCache() !== null ? 'CACHE' : 'SNAPSHOT'))
  const [carregando, setCarregando] = useState(false)
  const [tentativa, setTentativa] = useState(0)

  useEffect(() => {
    if (dados !== null && tentativa === 0) return // cache quente: não incomoda o BCB
    let cancelado = false
    setCarregando(true)

    void (async () => {
      try {
        const [cdi, meta, over, ipca, tr] = await Promise.all([
          buscarSerieSGS(SERIES_SGS.CDI_AA, { ultimos: 1 }),
          buscarSerieSGS(SERIES_SGS.META_SELIC_AA, { ultimos: 1 }),
          buscarSerieSGS(SERIES_SGS.SELIC_OVER_AA, { ultimos: 1 }),
          buscarSerieSGS(SERIES_SGS.IPCA_MENSAL, { ultimos: 1 }),
          buscarSerieSGS(SERIES_SGS.TR_DIARIA, { ultimos: 1 }),
        ])
        if (cancelado) return
        const c: Cache = {
          gravadoEm: Date.now(),
          cdi: cdi[0]!.valor.toString(),
          metaSelic: meta[0]!.valor.toString(),
          selicOver: over[0]!.valor.toString(),
          ipca: ipca[0]!.valor.toString(),
          tr: tr[0]!.valor.toString(),
          dataCdi: isoDe(cdi[0]!.data),
          dataMetaSelic: isoDe(meta[0]!.data),
          dataIpca: isoDe(ipca[0]!.data),
        }
        gravarCache(c)
        setDados(c)
        setFonte('BCB')
      } catch {
        // Silêncio proposital: o snapshot já cobre o caso, e um alerta de erro aqui
        // assustaria sem informar. O selo de procedência conta a verdade.
        if (!cancelado && dados === null) setFonte('SNAPSHOT')
      } finally {
        if (!cancelado) setCarregando(false)
      }
    })()

    return () => {
      cancelado = true
    }
  }, [tentativa, dados])

  return useMemo(() => {
    const cdi = dados ? D(dados.cdi) : SNAPSHOT_MERCADO.cdi.valor
    const metaSelic = dados ? D(dados.metaSelic) : SNAPSHOT_MERCADO.metaSelic.valor
    const selicOver = dados ? D(dados.selicOver) : SNAPSHOT_MERCADO.selicOver.valor
    const ipca = dados ? D(dados.ipca) : SNAPSHOT_MERCADO.ipcaMensal.valor
    const tr = dados ? D(dados.tr) : SNAPSHOT_MERCADO.tr.valor

    return {
      // Constante = projeção da taxa atual para o futuro. É o que "simular 2 anos de
      // CDI" significa na prática, e o motor marca o resultado como PROJETADO.
      market: marketDataConstante({ cdi, metaSelic, selicOver, ipcaMensal: ipca, tr }),
      indicadores: {
        cdi: {
          valor: `${cdi.times(100).toDecimalPlaces(2).toString().replace('.', ',')}%`,
          dataReferencia: dados?.dataCdi ?? SNAPSHOT_MERCADO.cdi.dataReferencia,
          fonte,
        },
        metaSelic: {
          valor: `${metaSelic.times(100).toDecimalPlaces(2).toString().replace('.', ',')}%`,
          dataReferencia: dados?.dataMetaSelic ?? SNAPSHOT_MERCADO.metaSelic.dataReferencia,
          fonte,
        },
        ipca: {
          valor: `${ipca.times(100).toDecimalPlaces(2).toString().replace('.', ',')}%`,
          dataReferencia: dados?.dataIpca ?? SNAPSHOT_MERCADO.ipcaMensal.dataReferencia,
          fonte,
        },
      },
      carregando,
      offline: fonte === 'SNAPSHOT',
      recarregar: () => setTentativa((t) => t + 1),
    }
  }, [dados, fonte, carregando])
}

export { SNAPSHOT_GERADO_EM }

const isoDe = (d: { y: number; m: number; d: number }): string =>
  `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`

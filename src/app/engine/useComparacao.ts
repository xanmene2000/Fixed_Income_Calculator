import { useDeferredValue, useMemo } from 'react'
import { addMonths, fromISO, type PlainDate } from '@core/date/plain-date.js'
import { calendarioPadrao } from '@core/date/business-calendar.js'
import { comparar } from '@compare/comparador.js'
import type { Investimento } from '@products/types.js'
import type { Indexador } from '@indexers/types.js'
import { parseMoedaCentavos, parsePercentParaFracao } from '../format/index.js'
import { useStore, type DraftInvestimento } from '../estado/store.js'
import { useMarketData } from '../mercado/useMarketData.js'
import { REGISTRY } from '../produtos/registry.js'
import { nomeAutomatico } from '../produtos/nome.js'
import { paraViewModel } from './paraViewModel.js'
import type { EstadoComparacao } from './viewmodels.js'

function montarIndexador(d: DraftInvestimento): Indexador | null {
  const r = parsePercentParaFracao(d.taxa)
  if (!r.ok) return null
  switch (d.indexador) {
    case 'PERCENTUAL_CDI':
      return { tipo: 'PERCENTUAL_CDI', percentual: r.valor }
    case 'PREFIXADO':
      return { tipo: 'PREFIXADO', taxaAA: r.valor }
    case 'IPCA_MAIS':
      return { tipo: 'IPCA_MAIS', spreadAA: r.valor }
  }
}

/** Draft -> Investimento. Devolve null quando falta dado; o erro vai para `faltando`. */
function montarInvestimento(
  d: DraftInvestimento,
  valor: ReturnType<typeof parseMoedaCentavos>,
  inicio: PlainDate,
  vencimento: PlainDate,
): Investimento | null {
  const apelido = d.apelido.trim() || nomeAutomatico(d)
  const base = { id: d.id, apelido, valorAplicado: valor, dataAplicacao: inicio, dataVencimento: vencimento }

  // A poupança não tem taxa a contratar: a remuneração é regra em lei.
  if (d.tipo === 'POUPANCA') return { ...base, classe: 'POUPANCA' }

  const ix = montarIndexador(d)
  if (ix === null) return null

  if (d.tipo === 'FUNDO') {
    const adm = parsePercentParaFracao(d.taxaAdm)
    if (!adm.ok) return null
    return { ...base, classe: 'FUNDO', indexador: ix, prazoFundo: d.prazoFundo, taxaAdmAA: adm.valor }
  }
  if (d.tipo === 'DEBENTURE') {
    return { ...base, classe: 'DEBENTURE', indexador: ix, incentivada: d.incentivada }
  }
  return { ...base, classe: d.tipo, indexador: ix }
}

/**
 * Deriva a comparação a partir do que está digitado.
 *
 * ÚNICO ponto do app que chama o motor. `useDeferredValue` no lugar de debounce
 * manual: idiomático no React 18, sem timer para limpar, e degrada sozinho se o
 * cálculo ficar pesado. Se `comparar()` passar de ~50ms, o caminho é mover para um
 * Web Worker — o `useMemo` vira `useSyncExternalStore` e nada mais no app muda.
 *
 * Cartões inválidos NÃO bloqueiam os válidos: travar a tela inteira por um campo vazio
 * é a falha de UX mais comum nesse tipo de app.
 */
export function useComparacao(): EstadoComparacao {
  const drafts = useStore((s) => s.drafts)
  const valorAplicado = useStore((s) => s.valorAplicado)
  const dataInicio = useStore((s) => s.dataInicio)
  const prazoMeses = useStore((s) => s.prazoMeses)

  const adiados = useDeferredValue(drafts)
  const { market } = useMarketData()

  return useMemo(() => {
    let inicio: PlainDate
    try {
      inicio = fromISO(dataInicio)
    } catch {
      return { estado: 'erro', mensagem: 'Data de início inválida.' }
    }

    const meses = Number(prazoMeses)
    if (!Number.isFinite(meses) || meses < 1) {
      return { estado: 'incompleto', faltando: ['Informe o prazo em meses.'] }
    }
    const valor = parseMoedaCentavos(valorAplicado)
    if (valor.lte(0)) return { estado: 'incompleto', faltando: ['Informe o valor a aplicar.'] }

    const vencimento = addMonths(inicio, meses)
    const faltando: string[] = []
    const investimentos: Investimento[] = []

    for (const d of adiados) {
      const inv = montarInvestimento(d, valor, inicio, vencimento)
      if (inv === null) faltando.push(`${d.apelido.trim() || REGISTRY[d.tipo].rotulo}: informe a taxa.`)
      else investimentos.push(inv)
    }

    if (investimentos.length === 0) {
      return { estado: 'incompleto', faltando: faltando.length ? faltando : ['Adicione um investimento.'] }
    }

    try {
      return {
        estado: 'ok',
        comparacao: paraViewModel(comparar(investimentos, { market, calendario: calendarioPadrao() })),
      }
    } catch (e) {
      return { estado: 'erro', mensagem: e instanceof Error ? e.message : 'Erro ao calcular.' }
    }
  }, [adiados, valorAplicado, dataInicio, prazoMeses, market])
}

import type { Decimal } from '@core/decimal.js'

/**
 * Como um papel remunera.
 *
 * Todas as taxas são FRAÇÃO DECIMAL: 0,125 = 12,5% a.a.; percentual 1,10 = 110% do CDI.
 * A conversão de/para "110,5%" digitado pelo usuário é da camada de aplicação.
 */
export type Indexador =
  | { readonly tipo: 'PREFIXADO'; readonly taxaAA: Decimal }
  | { readonly tipo: 'PERCENTUAL_CDI'; readonly percentual: Decimal }
  | { readonly tipo: 'CDI_MAIS'; readonly spreadAA: Decimal }
  | { readonly tipo: 'SELIC_MAIS'; readonly spreadAA: Decimal }
  | { readonly tipo: 'IPCA_MAIS'; readonly spreadAA: Decimal }
  | { readonly tipo: 'TR_MAIS'; readonly spreadAA: Decimal }
  | { readonly tipo: 'POUPANCA' }

export const descreverIndexador = (ix: Indexador): string => {
  switch (ix.tipo) {
    case 'PREFIXADO':
      return `${pct(ix.taxaAA)}% a.a. prefixado`
    case 'PERCENTUAL_CDI':
      return `${pct(ix.percentual)}% do CDI`
    case 'CDI_MAIS':
      return `CDI + ${pct(ix.spreadAA)}% a.a.`
    case 'SELIC_MAIS':
      return `Selic + ${pct(ix.spreadAA)}% a.a.`
    case 'IPCA_MAIS':
      return `IPCA + ${pct(ix.spreadAA)}% a.a.`
    case 'TR_MAIS':
      return `TR + ${pct(ix.spreadAA)}% a.a.`
    case 'POUPANCA':
      return 'Poupança'
  }
}

const pct = (v: Decimal): string => {
  const s = v.times(100).toDecimalPlaces(4).toString()
  return s.replace('.', ',')
}

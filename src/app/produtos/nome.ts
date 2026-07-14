import { REGISTRY } from './registry.js'
import type { DraftInvestimento } from '../estado/store.js'

/**
 * Nome derivado do que está preenchido.
 *
 * Existe porque um apelido chumbado vira MENTIRA: semear "CDB de 110% do CDI" como
 * texto literal e deixar o usuário mudar a taxa para 130 produz um cartão que se
 * contradiz. O nome automático acompanha os valores; o apelido digitado só sobrepõe
 * quando o usuário escolhe nomear.
 */
export function nomeAutomatico(d: DraftInvestimento): string {
  const def = REGISTRY[d.tipo]
  if (def.indexadores.length === 0) return def.rotulo // poupança não tem taxa

  const taxa = d.taxa.trim()
  if (taxa === '') return def.rotulo

  const base = d.tipo === 'CDB' ? 'CDB' : d.tipo === 'FUNDO' ? 'Fundo' : def.rotulo
  const incentivada = d.tipo === 'DEBENTURE' && d.incentivada ? ' incentivada' : ''

  switch (d.indexador) {
    case 'PERCENTUAL_CDI':
      return `${base}${incentivada} de ${taxa}% do CDI`
    case 'PREFIXADO':
      return `${base}${incentivada} prefixado de ${taxa}% a.a.`
    case 'IPCA_MAIS':
      return `${base}${incentivada} IPCA + ${taxa}%`
  }
}

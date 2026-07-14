import { antes, toISO, type PlainDate } from '@core/date/plain-date.js'
import { REGISTRY } from './registry.js'
import type { ContextoFiscal, RegraTributaria } from './types.js'

export class SemRegraFiscalError extends Error {
  constructor(ctx: ContextoFiscal) {
    super(
      `Nenhuma regra tributária para ${ctx.classe}/${ctx.titular} em ` +
        `${toISO(ctx.dataFatoGerador)}. Verifique o registry em src/tax/registry.ts.`,
    )
    this.name = 'SemRegraFiscalError'
  }
}

export class RegraAmbiguaError extends Error {
  constructor(ctx: ContextoFiscal, ids: readonly string[]) {
    super(
      `Regras empatadas em prioridade para ${ctx.classe}/${ctx.titular}: ${ids.join(', ')}. ` +
        `Ajuste a prioridade no registry — o desempate não pode ser a ordem do array.`,
    )
    this.name = 'RegraAmbiguaError'
  }
}

/** A regra vale em `data` se de <= data < ate (ou ate = null). */
export function vigenteEm(regra: RegraTributaria, data: PlainDate): boolean {
  const { de, ate } = regra.vigencia
  if (antes(data, de)) return false
  if (ate !== null && !antes(data, ate)) return false
  return true
}

/**
 * Escolhe a regra tributária aplicável.
 *
 * A data que decide vem da `ancoragem` da própria regra: o IR de renda fixa segue a
 * lei vigente no FATO GERADOR (resgate/cupom/come-cotas). Uma lei futura que preserve
 * o estoque anterior entra com ancoragem 'APLICACAO' e prioridade maior — por isso
 * este resolver não precisa saber nada sobre leis específicas.
 *
 * Empate de prioridade é erro, não sorteio: se duas regras disputam o mesmo caso, a
 * ordem do array decidiria em silêncio, e o bug apareceria como centavos errados.
 */
export function resolverRegra(
  ctx: ContextoFiscal,
  registry: readonly RegraTributaria[] = REGISTRY,
): RegraTributaria {
  const candidatas = registry
    .filter((r) => vigenteEm(r, r.ancoragem === 'APLICACAO' ? ctx.dataAplicacao : ctx.dataFatoGerador))
    .filter((r) => r.aplicaSe(ctx))

  if (candidatas.length === 0) throw new SemRegraFiscalError(ctx)

  const maxPrioridade = Math.max(...candidatas.map((r) => r.prioridade))
  const vencedoras = candidatas.filter((r) => r.prioridade === maxPrioridade)
  if (vencedoras.length > 1) {
    throw new RegraAmbiguaError(ctx, vencedoras.map((r) => r.id))
  }
  return vencedoras[0]!
}

import { D, UM, ZERO, type Decimal } from '@core/decimal.js'
import type { FluxoDescontado } from './pricing.js'

export interface Duration {
  /** Macaulay, em anos (base 252). Prazo médio ponderado pelo valor presente. */
  readonly macaulayAnos: Decimal
  /** Modificada: sensibilidade do preço a 1 p.p. de taxa. */
  readonly modificada: Decimal
  readonly convexidade: Decimal
}

/**
 * Duration de Macaulay, modificada e convexidade a partir dos fluxos descontados.
 *
 *   D      = Σ[(du_j/252) × PV_j] / Σ PV_j
 *   D_mod  = D / (1 + i)
 *   C      = Σ[(du_j/252) × (du_j/252 + 1) × PV_j] / [(1+i)² × Σ PV_j]
 *
 * Para zero-cupom (LTN, LFT, NTN-B Principal) a Macaulay é exatamente du/252 — não há
 * fluxo intermediário para puxar a média. Fixado em teste.
 */
export function calcularDuration(fluxos: readonly FluxoDescontado[], taxaAA: Decimal): Duration {
  const somaPV = fluxos.reduce((acc, f) => acc.plus(f.valorPresente), ZERO)
  if (somaPV.lte(ZERO) || fluxos.length === 0) {
    return { macaulayAnos: ZERO, modificada: ZERO, convexidade: ZERO }
  }

  let somaPonderada = ZERO
  let somaConvexa = ZERO
  for (const f of fluxos) {
    const t = D(f.diasUteis).div(252)
    somaPonderada = somaPonderada.plus(t.times(f.valorPresente))
    somaConvexa = somaConvexa.plus(t.times(t.plus(UM)).times(f.valorPresente))
  }

  const macaulayAnos = somaPonderada.div(somaPV)
  return {
    macaulayAnos,
    modificada: macaulayAnos.div(UM.plus(taxaAA)),
    convexidade: somaConvexa.div(UM.plus(taxaAA).pow(2).times(somaPV)),
  }
}

/**
 * Variação de preço estimada por duration + convexidade.
 *
 *   ΔP/P ≈ −D_mod × Δi + ½ × C × (Δi)²
 *
 * É aproximação de 2ª ordem: serve para explicar ao usuário POR QUE o preço se moveu,
 * não para precificar. O número exibido deve vir de `precificar` na taxa nova.
 */
export function variacaoEstimada(d: Duration, deltaTaxa: Decimal): Decimal {
  const primeiraOrdem = d.modificada.negated().times(deltaTaxa)
  const segundaOrdem = d.convexidade.times(deltaTaxa.pow(2)).div(2)
  return primeiraOrdem.plus(segundaOrdem)
}

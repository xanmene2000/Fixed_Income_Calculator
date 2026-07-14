import { UM, ZERO, type Decimal } from '@core/decimal.js'

/**
 * Taxa BRUTA que um papel tributado precisa pagar para empatar com um isento.
 *
 *   i_bruta = i_isenta / (1 − aliquotaIR)
 *
 * Ex.: LCA de 95% do CDI em 2 anos (IR de 15%) equivale a 95%/0,85 = 111,76% do CDI.
 * É a tradução que o investidor procura — e a razão de a LCA de 95% ganhar do CDB de 110%.
 *
 * LIMITE: a fórmula fechada só é exata quando não há eventos intermediários nem IOF.
 * Para fundos (come-cotas), Tesouro (custódia) ou prazos < 30 dias ela é APROXIMAÇÃO —
 * use `equivalenciaExata` do comparador, que roda a simulação de verdade.
 */
export function grossUp(taxaIsenta: Decimal, aliquotaIR: Decimal): Decimal {
  if (aliquotaIR.gte(UM)) throw new RangeError('Alíquota de IR >= 100% não faz sentido.')
  return taxaIsenta.div(UM.minus(aliquotaIR))
}

/**
 * Caminho inverso: quanto sobra de um bruto depois do IR.
 *
 *   i_liquida = i_bruta × (1 − aliquotaIR)
 */
export function grossDown(taxaBruta: Decimal, aliquotaIR: Decimal): Decimal {
  return taxaBruta.times(UM.minus(aliquotaIR))
}

/**
 * Quanto do CDI ACUMULADO no período um rendimento líquido representa.
 *
 * A métrica que põe isento e tributado na mesma régua: "esse resultado equivale a
 * quantos % do CDI, já limpo de imposto?".
 *
 * ARMADILHA DE UX — o rótulo importa. Este número NÃO é o percentual contratado, e
 * fica sistematicamente ABAIXO dele. Um papel de 95% do CDI entrega, do CDI acumulado:
 *
 *     1 dia -> 95,000%      1 ano  -> 94,757%
 *     2 anos -> 94,508%     10 anos -> 92,250%
 *
 * A causa é a convexidade da capitalização: os 95% incidem sobre a taxa DIÁRIA, e a
 * taxa cheia do CDI, sendo maior, capitaliza mais agressivamente. A razão entre os
 * montantes acumulados só vale 95% no primeiro dia.
 *
 * Portanto a UI deve rotular isto como "% do CDI acumulado no período" — nunca
 * "% do CDI". Quem digitou 95 e lê 94,5 conclui, com razão, que a conta está errada.
 * Fixado em tests/unit/comparador.test.ts.
 */
export function percentualCdiEquivalente(
  fatorLiquido: Decimal,
  fatorCdi100: Decimal,
): Decimal | undefined {
  const rendimentoCdi = fatorCdi100.minus(UM)
  if (rendimentoCdi.lte(ZERO)) return undefined // CDI zero: a razão não significa nada
  return fatorLiquido.minus(UM).div(rendimentoCdi)
}

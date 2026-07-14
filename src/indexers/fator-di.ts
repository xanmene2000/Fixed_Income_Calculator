import { D, trunc, UM, type Decimal } from '@core/decimal.js'

const UM_SOBRE_252 = D(1).div(252)

/**
 * Memo da TDI por valor de CDI.
 *
 * `Decimal.pow` com expoente fracionário e precisão 40 custa caro, e a TDI é função
 * pura de um único número. Na prática o CDI projetado é constante, então um papel de
 * dois anos pedia ~500 vezes o MESMO cálculo. Sem isto a suíte de propriedades leva
 * mais de um minuto — e o app, que recalcula a cada tecla digitada, ficaria travado.
 *
 * Cache sem limite é seguro aqui: a chave é o CDI, e o universo de taxas distintas
 * numa sessão é de dezenas, não de milhares.
 */
const memoTdi = new Map<string, Decimal>()

/**
 * Taxa DI diária (TDI) a partir do CDI anualizado.
 *
 *   TDI_k = (1 + DI_k)^(1/252) − 1,  TRUNCADO em 8 casas decimais
 *
 * `di` é fração decimal (0,1065 = 10,65% a.a.) — o Caderno de Fórmulas escreve
 * DI_k/100 porque parte do percentual; aqui a divisão por 100 já foi feita na borda.
 *
 * O truncamento em 8 casas é da metodologia, não uma escolha nossa: arredondar aqui
 * faz o resultado divergir do extrato do banco já no primeiro dia.
 */
export function tdi(di: Decimal): Decimal {
  const chave = di.toString()
  const cacheado = memoTdi.get(chave)
  if (cacheado !== undefined) return cacheado
  const valor = trunc(UM.plus(di).pow(UM_SOBRE_252).minus(UM), 8)
  memoTdi.set(chave, valor)
  return valor
}

/**
 * Fator DI acumulado — Caderno de Fórmulas CETIP/B3 (CDB/DI).
 *
 *   FatorDI = Π_{k=1..n} (1 + TDI_k × p)
 *
 * com CADA fator acumulado parcial truncado em 16 casas. O truncamento é por dia,
 * dentro do laço: truncar só o produto final dá um número diferente.
 *
 * @param serieDI CDI anualizado (fração) de cada dia útil do período
 * @param percentual fração do CDI contratada (1.10 = 110% do CDI)
 *
 * ATENÇÃO: "% do CDI" e "CDI + spread" são multiplicativos e mutuamente exclusivos.
 * 110% do CDI NÃO equivale a CDI + 1,065% — nunca converta um no outro.
 */
export function fatorDI(serieDI: readonly Decimal[], percentual: Decimal): Decimal {
  let acumulado = UM
  for (const di of serieDI) {
    acumulado = trunc(acumulado.times(UM.plus(tdi(di).times(percentual))), 16)
  }
  return acumulado
}

/**
 * Fator do spread em CDI + x% a.a.
 *
 *   FatorSpread = [(1 + spread)^(1/252)]^n,  TRUNCADO em 9 casas
 */
export function fatorSpread(spreadAA: Decimal, diasUteis: number): Decimal {
  if (diasUteis <= 0) return UM
  return trunc(UM.plus(spreadAA).pow(D(1).div(252)).pow(diasUteis), 9)
}

/**
 * Fator de juros de um CDI + spread.
 *
 *   FatorJuros = FatorDI × FatorSpread,  TRUNCADO em 9 casas
 *
 * Note que o FatorDI aqui usa percentual 100% — em CDI + spread o percentual do CDI
 * é sempre 1, e o prêmio vem pelo spread. Misturar os dois é erro de modelagem.
 */
export function fatorJurosCdiMaisSpread(
  serieDI: readonly Decimal[],
  spreadAA: Decimal,
): Decimal {
  return trunc(fatorDI(serieDI, UM).times(fatorSpread(spreadAA, serieDI.length)), 9)
}

import { brl, D, UM, ZERO, type Decimal } from '@core/decimal.js'
import { calendarioPadrao } from '@core/date/business-calendar.js'
import { fatorDI } from '@indexers/fator-di.js'
import { simular, type ContextoSimulacao } from '@products/engine.js'
import { indexadorDe, type Investimento, type ResultadoSimulacao } from '@products/types.js'
import { percentualCdiEquivalente } from './gross-up.js'

export interface ItemComparado {
  readonly resultado: ResultadoSimulacao
  /** Quanto do CDI o LÍQUIDO representa. Põe isento e tributado na mesma régua. */
  readonly percentualCdiEquivalente?: Decimal
  readonly vencedor: boolean
  /** Diferença de rendimento líquido contra o vencedor (<= 0). */
  readonly diferencaParaVencedor: Decimal
}

export interface Comparacao {
  /** Ordenado por rendimento líquido, do maior para o menor. */
  readonly itens: readonly ItemComparado[]
  readonly vencedor: ItemComparado
  /**
   * % do CDI que o segundo colocado (tributado) precisaria pagar para empatar com o
   * vencedor isento. Resolvido por bisseção sobre `simular()`, não pela fórmula.
   *
   * Ausente quando a comparação não é isento × tributado em % do CDI.
   */
  readonly equivalenciaExata?: Decimal
  /**
   * A diferença para o segundo colocado é irrelevante na prática (< 0,1% do capital).
   * A UI deve suprimir o selo de "melhor" nesse caso: destacar um vencedor que ganha
   * por centavos faz o usuário decidir pelo critério errado.
   */
  readonly empateTecnico: boolean
  /** Frase pronta para o painel de veredito. */
  readonly veredito: string
}

/**
 * Compara investimentos pelo rendimento LÍQUIDO.
 *
 * Simula todos de verdade em vez de aplicar gross-up analítico: a fórmula fechada
 * ignora IOF, come-cotas e custódia, e daria a resposta errada justamente nos casos
 * em que o usuário mais precisa de ajuda.
 */
export function comparar(investimentos: readonly Investimento[], ctx: ContextoSimulacao): Comparacao {
  if (investimentos.length === 0) throw new RangeError('Nada a comparar.')

  const calendario = ctx.calendario ?? calendarioPadrao()
  const resultados = investimentos.map((i) => simular(i, ctx))

  const ordenados = [...resultados].sort((a, b) => b.rendimentoLiquido.comparedTo(a.rendimentoLiquido))
  const melhor = ordenados[0]!

  const itens: ItemComparado[] = ordenados.map((r) => ({
    resultado: r,
    ...(cdiEquivalenteDe(r, calendario, ctx) !== undefined
      ? { percentualCdiEquivalente: cdiEquivalenteDe(r, calendario, ctx)! }
      : {}),
    vencedor: r === melhor,
    diferencaParaVencedor: r.rendimentoLiquido.minus(melhor.rendimentoLiquido),
  }))

  const equivalencia = calcularEquivalenciaExata(itens, ctx)

  return {
    itens,
    vencedor: itens[0]!,
    ...(equivalencia !== undefined ? { equivalenciaExata: equivalencia } : {}),
    empateTecnico: ehEmpateTecnico(itens),
    veredito: montarVeredito(itens, equivalencia),
  }
}

/**
 * Quanto o tributado precisaria pagar, em % do CDI, para empatar com o isento.
 *
 * Resolvido por BISSEÇÃO sobre `simular()` — não pela fórmula fechada `i/(1−t)`.
 *
 * A fórmula do gross-up está errada aqui, e não por pouco. Ela assume que o imposto
 * incide sobre a TAXA, mas o IR de renda fixa incide sobre o GANHO ACUMULADO, só no
 * resgate. Isso dá ao papel tributado um benefício de diferimento: o valor cheio
 * capitaliza o prazo inteiro e só então é tributado. O benefício cresce com a taxa e
 * com o prazo, então o ponto de equilíbrio NÃO é constante:
 *
 *   LCA de 95% isenta, 2 anos, IR de 15%  ->  gross-up diz 111,76% SEMPRE
 *     CDI a 6,00%   -> equilíbrio real 110,73%
 *     CDI a 10,65%  -> equilíbrio real 110,03%
 *     CDI a 14,15%  -> equilíbrio real 109,55%
 *
 * Com o CDI a 14,15%, um CDB de 110% GANHA da LCA de 95% — e o gross-up analítico
 * diria o contrário, fazendo o usuário recusar o melhor negócio. Por isso o número
 * exibido tem de vir daqui.
 */
function calcularEquivalenciaExata(
  itens: readonly ItemComparado[],
  ctx: ContextoSimulacao,
): Decimal | undefined {
  if (itens.length < 2) return undefined
  const isento = itens.find((i) => i.resultado.custos.ir.isZero())
  const tributado = itens.find((i) => i.resultado.aliquotaIRNominal.gt(ZERO))
  if (!isento || !tributado) return undefined

  const base = tributado.resultado.investimento
  if (indexadorDe(base).tipo !== 'PERCENTUAL_CDI') return undefined

  const alvo = isento.resultado.rendimentoLiquido
  const liquidoCom = (pct: Decimal): Decimal =>
    simular({ ...base, indexador: { tipo: 'PERCENTUAL_CDI', percentual: pct } } as Investimento, ctx)
      .rendimentoLiquido

  let lo = D('0.5')
  let hi = D('3')
  if (liquidoCom(hi).lt(alvo)) return undefined // nem 300% do CDI empata: fora de faixa

  // 60 iterações levam a precisão bem abaixo de um centavo.
  for (let i = 0; i < 60; i++) {
    const mid = lo.plus(hi).div(2)
    if (liquidoCom(mid).lt(alvo)) lo = mid
    else hi = mid
  }
  return lo.plus(hi).div(2)
}

function ehEmpateTecnico(itens: readonly ItemComparado[]): boolean {
  if (itens.length < 2) return false
  const [a, b] = [itens[0]!, itens[1]!]
  return a.resultado.rendimentoLiquido
    .minus(b.resultado.rendimentoLiquido)
    .div(a.resultado.valorAplicado)
    .lt(LIMIAR_EMPATE_TECNICO)
}

/** Quantos % do CDI o líquido deste papel representa no mesmo período. */
function cdiEquivalenteDe(
  r: ResultadoSimulacao,
  calendario: ReturnType<typeof calendarioPadrao>,
  ctx: ContextoSimulacao,
): Decimal | undefined {
  const serie = calendario
    .diasUteisEntre(r.dataInicio, r.dataResgate)
    .map((d) => ctx.market.cdiEm(d).valor)
  if (serie.length === 0) return undefined
  return percentualCdiEquivalente(r.valorLiquido.div(r.valorAplicado), fatorDI(serie, UM))
}

/**
 * Abaixo disto a diferença não é decisão de investimento, é ruído.
 *
 * 0,1% do capital em dois anos equivale a menos de 0,05% a.a. — bem dentro do que
 * uma variação de CDI ou um dia útil a mais engole. Dizer "esse rende mais" por
 * R$ 0,65 em R$ 10.000 é tecnicamente verdade e praticamente mentira: leva o usuário
 * a decidir pelo número errado, quando o que importa é liquidez, carência e FGC.
 */
const LIMIAR_EMPATE_TECNICO = D('0.001')

function montarVeredito(itens: readonly ItemComparado[], equivalencia?: Decimal): string {
  const v = itens[0]!
  const nome = nomeDe(v.resultado)
  if (itens.length === 1) return `${nome} rende ${brl(v.resultado.rendimentoLiquido)} líquidos.`

  const segundo = itens[1]!
  const vantagem = v.resultado.rendimentoLiquido.minus(segundo.resultado.rendimentoLiquido)
  const relativa = vantagem.div(v.resultado.valorAplicado)
  const empateTecnico = relativa.lt(LIMIAR_EMPATE_TECNICO)

  const partes: string[] = []

  if (empateTecnico) {
    partes.push(
      `${nome} e ${nomeDe(segundo.resultado)} empatam na prática: ` +
        `${brl(vantagem)} de diferença em ${brl(v.resultado.valorAplicado)} aplicados.`,
      'Com valores tão próximos, decida pela liquidez, pela carência e pela cobertura do FGC.',
    )
    return partes.join(' ')
  }

  partes.push(`${nome} rende mais.`)

  // A explicação que o investidor procura: por que o isento ganha mesmo com taxa menor.
  //
  // O número exibido é a equivalência EXATA (bisseção sobre simular()), não o gross-up
  // analítico. Ver calcularEquivalenciaExata: a fórmula i/(1−t) ignora o diferimento do
  // imposto e superestima o que o tributado precisa pagar.
  if (v.resultado.custos.ir.isZero() && segundo.resultado.aliquotaIRNominal.gt(ZERO)) {
    if (equivalencia !== undefined) {
      partes.push(
        `Por ser isento de IR, equivale a um papel tributado de ` +
          `${pct(equivalencia)}% do CDI no mesmo prazo.`,
      )
    } else {
      partes.push('Por ser isento de IR, entrega mais líquido com a mesma taxa bruta.')
    }
  }

  // Quando o TRIBUTADO ganha, dizer o porquê é igualmente útil — e contraintuitivo:
  // o imposto só incide no resgate, então o valor cheio capitalizou o prazo todo.
  if (v.resultado.aliquotaIRNominal.gt(ZERO) && segundo.resultado.custos.ir.isZero() && equivalencia !== undefined) {
    const ix = indexadorDe(v.resultado.investimento)
    if (ix.tipo === 'PERCENTUAL_CDI') {
      partes.push(
        `Mesmo pagando ${pct(v.resultado.aliquotaIRNominal, 1)}% de IR, ele ganha: ` +
          `bastavam ${pct(equivalencia)}% do CDI para empatar, e ele paga ${pct(ix.percentual)}%. ` +
          `O imposto só incide no resgate, então o valor cheio rendeu o prazo inteiro.`,
      )
    }
  }

  partes.push(
    `São ${brl(v.resultado.rendimentoLiquido)} líquidos, ` +
      `${brl(vantagem)} a mais que ${nomeDe(segundo.resultado)}.`,
  )

  return partes.join(' ')
}

/** Percentual em pt-BR a partir de fração. */
const pct = (v: Decimal, casas = 1): string =>
  v.times(100).toDecimalPlaces(casas).toString().replace('.', ',')

const nomeDe = (r: ResultadoSimulacao): string =>
  r.investimento.apelido ?? `${r.investimento.classe}`

export { D }

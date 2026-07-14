import { D, emReais, potencia252, UM, ZERO, type Decimal } from '@core/decimal.js'

/** Taxa de custódia da B3 sobre o Tesouro Direto: 0,20% a.a. */
export const TAXA_CUSTODIA_AA = D('0.002')

/** Isenção de custódia para Tesouro Selic, por CPF, sobre o estoque. */
export const TETO_ISENCAO_SELIC = D(10000)

/**
 * Parcela do Tesouro Selic sujeita à custódia.
 *
 * A isenção de R$ 10.000 é POR CPF e incide sobre o EXCEDENTE — não é tudo-ou-nada.
 * Quem tem R$ 25.000 em Tesouro Selic paga custódia sobre R$ 15.000, não sobre tudo.
 *
 * Quando o CPF tem mais de um título Selic, o teto é rateado proporcionalmente, e por
 * isso `estoqueOutrosSelic` existe: sem ele o motor isentaria R$ 10.000 em CADA título.
 */
export function baseCustodiaSelic(valorMercado: Decimal, estoqueOutrosSelic: Decimal = ZERO): Decimal {
  const totalCpf = valorMercado.plus(estoqueOutrosSelic)
  if (totalCpf.lte(TETO_ISENCAO_SELIC)) return ZERO
  const excedente = totalCpf.minus(TETO_ISENCAO_SELIC)
  // Rateio proporcional do teto entre os títulos Selic do CPF.
  const base = excedente.times(valorMercado).div(totalCpf)
  return base.gt(valorMercado) ? valorMercado : base
}

export interface ArgsCustodia {
  /** Valor de mercado do título no período. */
  readonly valorMercado: Decimal
  readonly diasUteis: number
  /** Tesouro Selic goza da isenção; os demais, não. */
  readonly isentavel: boolean
  readonly estoqueOutrosSelic?: Decimal
}

/**
 * Custódia acumulada no período, pro-rata em dias úteis (base 252).
 *
 *   custódia = base × [(1 + 0,002)^(du/252) − 1]
 *
 * Simplificação consciente: usa o valor de mercado como constante no período, em vez
 * de provisionar dia a dia sobre o saldo que cresce. Para 0,20% a.a. a diferença fica
 * na casa dos centavos e o ganho de clareza compensa. Se um dia importar, o lugar de
 * corrigir é aqui — a interface não muda.
 */
export function custodiaAcumulada(args: ArgsCustodia): Decimal {
  const base = args.isentavel
    ? baseCustodiaSelic(args.valorMercado, args.estoqueOutrosSelic ?? ZERO)
    : args.valorMercado
  if (base.lte(ZERO) || args.diasUteis <= 0) return ZERO
  return emReais(base.times(potencia252(UM.plus(TAXA_CUSTODIA_AA), args.diasUteis).minus(UM)))
}

import Decimal from 'decimal.js'

/**
 * Precisão 40 dígitos: `pow` fracionário (usado no fator DI, em (1+i)^(1/252)) é
 * calculado por série e sua exatidão depende desta configuração. Truncar em 8 casas
 * um resultado calculado com precisão 20 pode devolver a última casa errada.
 */
Decimal.set({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -30,
  toExpPos: 40,
})

export { Decimal }
export type DecimalValue = Decimal.Value

export const D = (v: DecimalValue): Decimal => new Decimal(v)

export const ZERO = D(0)
export const UM = D(1)
export const CEM = D(100)

/** Base de dias úteis por ano no mercado brasileiro. */
export const BASE_252 = D(252)

/**
 * Truncamento (corta, nunca sobe). É o que a B3/CETIP manda fazer:
 * TDI em 8 casas, fator DI acumulado em 16, cotação do Tesouro em 4, PU em 2.
 * Usar arredondamento no lugar disto faz o resultado divergir do banco.
 */
export const trunc = (v: Decimal, casas: number): Decimal =>
  v.toDecimalPlaces(casas, Decimal.ROUND_DOWN)

/**
 * Arredondamento comercial (half-up). É o que a Receita e os bancos usam para
 * valores em reais e tributos. Note que difere de `Number.toFixed`, que usa a
 * representação binária e devolve 1.00 para 1.005 — por isso `toFixed` é banido
 * neste projeto (ver .eslintrc.cjs).
 */
export const round = (v: Decimal, casas: number): Decimal =>
  v.toDecimalPlaces(casas, Decimal.ROUND_HALF_UP)

/** Arredonda para centavos. Só deve ser chamado na materialização de um evento. */
export const emReais = (v: Decimal): Decimal => round(v, 2)

/**
 * Texto com N casas, para a memória de cálculo do motor.
 *
 * Único ponto do motor autorizado a chamar `toFixed` (ver .eslintrc.cjs): aqui o
 * receptor é sempre um Decimal, cujo `toFixed` é exato — diferente do `toFixed` do
 * `Number`, que passa pelo float e devolve "1.00" para 1.005.
 *
 * Isto é texto de auditoria em formato neutro, NÃO formatação pt-BR: a apresentação
 * com R$ e vírgula decimal é responsabilidade da camada de aplicação.
 */
export const txt = (v: Decimal, casas = 2): string => round(v, casas).toFixed(casas)

/** Percentual em texto, ex.: 0.175 -> "17,5". */
export const txtPct = (v: Decimal, casas = 1): string =>
  txt(v.times(CEM), casas).replace('.', ',')

/**
 * Reais em pt-BR, para a memória de cálculo e o veredito.
 *
 * Exceção consciente à regra "formatação é da camada de app": memória e veredito são
 * PROSA montada pelo motor e lida pelo usuário. Quebrá-las em fragmentos para a UI
 * remontar produziria texto pior — e deixar o número cru vazaria "10000.00" para um
 * leitor brasileiro, que lê isso como dez mil e não como dez mil reais.
 *
 * Só isto: números estruturados seguem saindo como Decimal e são formatados em
 * `app/format`.
 */
export const brl = (v: Decimal): string => {
  const [inteiro, dec] = txt(v.abs(), 2).split('.')
  const milhar = inteiro!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${v.isNegative() ? '−' : ''}R$ ${milhar},${dec}`
}

/**
 * Eleva à potência fracionária du/252. Concentrado aqui para que a convenção
 * de base 252 apareça num lugar só.
 */
export const potencia252 = (base: Decimal, diasUteis: number): Decimal =>
  base.pow(D(diasUteis).div(BASE_252))

/**
 * Taxa anual efetiva a partir de um fator acumulado, base 252.
 * (1 + R)^(252/du) − 1
 */
export const anualizar252 = (fator: Decimal, diasUteis: number): Decimal => {
  if (diasUteis <= 0) return ZERO
  return fator.pow(BASE_252.div(D(diasUteis))).minus(UM)
}

/**
 * Taxa anual efetiva a partir de um fator acumulado, base 365 (dias corridos).
 * Usada para comparar com a poupança, que não roda em dias úteis.
 */
export const anualizar365 = (fator: Decimal, diasCorridos: number): Decimal => {
  if (diasCorridos <= 0) return ZERO
  return fator.pow(D(365).div(D(diasCorridos))).minus(UM)
}

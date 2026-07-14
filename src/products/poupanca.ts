import { anualizar365, brl, D, emReais, txt, UM, ZERO, type Decimal } from '@core/decimal.js'
import { addMonths, antes, diasCorridos, pd, toISO, type PlainDate } from '@core/date/plain-date.js'
import type { MarketData, Procedencia } from '@market/types.js'

/** Acima desta meta Selic a poupança rende 0,5% a.m. + TR (Lei 12.703/2012). */
export const LIMIAR_SELIC = D('0.085')
/** Rendimento mensal fixo no regime de Selic alta. */
export const RENDIMENTO_MENSAL_ALTO = D('0.005')
/** Fração da Selic no regime de Selic baixa. */
export const FRACAO_SELIC_BAIXA = D('0.70')

export interface AniversarioPoupanca {
  readonly data: PlainDate
  readonly saldoAntes: Decimal
  readonly selic: Decimal
  readonly tr: Decimal
  readonly rendimento: Decimal
  readonly saldoDepois: Decimal
  readonly regime: 'SELIC_ALTA' | 'SELIC_BAIXA'
  readonly memoria: string
}

export interface ResultadoPoupanca {
  readonly valorAplicado: Decimal
  readonly valorFinal: Decimal
  readonly rendimento: Decimal
  readonly aniversarios: readonly AniversarioPoupanca[]
  readonly diasCorridos: number
  readonly rentabilidadeAA365: Decimal
  readonly procedencia: Procedencia
  /** Dias após o último aniversário que não renderam nada. */
  readonly diasPerdidos: number
}

/**
 * Data do n-ésimo aniversário de um depósito.
 *
 * Regra do BCB que quase todo simulador caseiro erra: depósito feito em 29, 30 ou 31
 * tem aniversário no **dia 1º** — não no último dia do mês. Um depósito em 31/01
 * aniversaria em 01/03, não em 28/02.
 *
 * AMBIGUIDADE CONHECIDA — a norma diz "dia 1º do mês seguinte", e "seguinte" a quê não
 * é explícito. Duas leituras:
 *
 *   (a) mês seguinte ao do DEPÓSITO  -> 31/01 aniversaria em 01/02, um dia depois
 *   (b) mês seguinte ao do aniversário inexistente ("31/02") -> 01/03, ~um mês depois
 *
 * Adotamos (b): a leitura (a) daria um mês inteiro de juros por um dia de aplicação,
 * o que nenhum banco pratica. Consequência aceita: quem deposita em 29/12 espera 34
 * dias pelo primeiro crédito (aniversário em 01/02) — a regra penaliza o fim do mês.
 *
 * PENDENTE DE VERIFICAÇÃO contra a Calculadora do Cidadão do BCB, junto com a TR.
 */
export function aniversarioPoupanca(deposito: PlainDate, n: number): PlainDate {
  if (deposito.d >= 29) {
    // O dia de aniversário passa a ser o 1º, e o primeiro crédito é o primeiro dia 1º
    // que fica a cerca de um mês do depósito — não o do mês imediatamente seguinte.
    // Depósito em 31/01 aniversaria em 01/03 (29 dias depois), não em 01/02: o mês
    // "31/02" não existe e rola para o dia 1º seguinte. Ancorar em +1 mês daria um
    // primeiro período de 1 dia rendendo um mês inteiro de juros.
    return addMonths(pd(deposito.y, deposito.m, 1), n + 1)
  }
  return addMonths(deposito, n)
}

/**
 * Rendimento mensal da poupança na data do aniversário.
 *
 *   Meta Selic > 8,5% a.a.  =>  0,5% a.m. + TR
 *   Meta Selic <= 8,5% a.a. =>  70% da Selic (mensalizada) + TR
 *
 * A regra é reavaliada A CADA aniversário, com a Selic vigente naquele dia — uma
 * simulação longa pode alternar entre os dois regimes.
 */
export function rendimentoMensalPoupanca(metaSelic: Decimal): {
  juros: Decimal
  regime: 'SELIC_ALTA' | 'SELIC_BAIXA'
} {
  if (metaSelic.gt(LIMIAR_SELIC)) {
    return { juros: RENDIMENTO_MENSAL_ALTO, regime: 'SELIC_ALTA' }
  }
  // Mensalização composta, não divisão por 12.
  return {
    juros: UM.plus(metaSelic.times(FRACAO_SELIC_BAIXA)).pow(UM.div(12)).minus(UM),
    regime: 'SELIC_BAIXA',
  }
}

export interface ArgsPoupanca {
  readonly valorAplicado: Decimal
  readonly dataAplicacao: PlainDate
  readonly dataResgate: PlainDate
  readonly market: MarketData
}

/**
 * Simula a caderneta de poupança.
 *
 * Caminho próprio, fora do `simular()` genérico, porque a poupança não tem fator
 * contínuo: ela rende SÓ no aniversário mensal, sem pro-rata. Resgatar um dia antes
 * do aniversário perde o mês inteiro — é a característica que mais surpreende o
 * poupador, e o motor precisa mostrá-la (ver `diasPerdidos`).
 *
 * Isenta de IR e IOF para PF (Lei 8.981/1995, art. 68, II).
 */
export function simularPoupanca(args: ArgsPoupanca): ResultadoPoupanca {
  const { valorAplicado, dataAplicacao, dataResgate, market } = args
  if (antes(dataResgate, dataAplicacao)) {
    throw new RangeError(
      `Resgate (${toISO(dataResgate)}) anterior ao depósito (${toISO(dataAplicacao)}).`,
    )
  }

  const aniversarios: AniversarioPoupanca[] = []
  let saldo = valorAplicado
  let projetado = false
  let observado = false
  let n = 1
  let ultimoAniversario = dataAplicacao

  for (;;) {
    const data = aniversarioPoupanca(dataAplicacao, n)
    if (antes(dataResgate, data)) break // não completou o mês: não rende nada

    const cotSelic = market.metaSelicEm(data)
    // A TR do período é a da DATA-BASE em que o período começou (o aniversário
    // anterior, ou o próprio depósito no primeiro mês) — não a do mês do aniversário.
    // A série 226 publica um valor por data-base válido por exatamente um mês.
    const cotTr = market.trDoPeriodo(ultimoAniversario)
    if (cotSelic.procedencia === 'PROJETADO' || cotTr.procedencia === 'PROJETADO') projetado = true
    else observado = true

    const { juros, regime } = rendimentoMensalPoupanca(cotSelic.valor)
    const saldoAntes = saldo
    // TR e juros são multiplicativos: o saldo é corrigido pela TR e depois remunerado.
    saldo = emReais(saldo.times(UM.plus(cotTr.valor)).times(UM.plus(juros)))

    aniversarios.push({
      data,
      saldoAntes,
      selic: cotSelic.valor,
      tr: cotTr.valor,
      rendimento: saldo.minus(saldoAntes),
      saldoDepois: saldo,
      regime,
      memoria:
        regime === 'SELIC_ALTA'
          ? `${brl(saldoAntes)} × (1 + TR ${txt(cotTr.valor.times(100), 4).replace('.', ',')}%) × (1 + 0,5%) = ${brl(saldo)} ` +
            `— Selic de ${txt(cotSelic.valor.times(100), 2).replace('.', ',')}% está acima de 8,5% a.a.`
          : `${brl(saldoAntes)} × (1 + TR ${txt(cotTr.valor.times(100), 4).replace('.', ',')}%) × (1 + ${txt(juros.times(100), 4).replace('.', ',')}%) = ${brl(saldo)} ` +
            `— 70% da Selic de ${txt(cotSelic.valor.times(100), 2).replace('.', ',')}%, mensalizada`,
    })
    ultimoAniversario = data
    n++
  }

  const dc = diasCorridos(dataAplicacao, dataResgate)
  const diasPerdidos = diasCorridos(ultimoAniversario, dataResgate)

  return {
    valorAplicado,
    valorFinal: saldo,
    rendimento: saldo.minus(valorAplicado),
    aniversarios,
    diasCorridos: dc,
    rentabilidadeAA365: dc > 0 ? anualizar365(saldo.div(valorAplicado), dc) : ZERO,
    procedencia: projetado ? 'PROJETADO' : observado ? 'BCB' : 'INFORMADO',
    diasPerdidos,
  }
}

export { D }

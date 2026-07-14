import { anualizar252, brl, D, emReais, potencia252, round, txtPct, UM, ZERO, type Decimal } from '@core/decimal.js'
import type { BusinessCalendar } from '@core/date/business-calendar.js'
import { antes, diasCorridos, igual, toISO, type PlainDate } from '@core/date/plain-date.js'
import { calcularFator } from '@indexers/compose.js'
import type { Indexador } from '@indexers/types.js'
import type { MarketData, Procedencia } from '@market/types.js'
import { aliquotaPorPrazo } from '@tax/apply.js'
import { COME_COTAS_RF } from '@tax/rules/come-cotas.js'
import { IR_REGRESSIVO_RF } from '@tax/rules/ir-regressivo.js'
import type { PrazoFundo } from '@tax/types.js'
import type { EventoFluxo } from './types.js'

export interface ArgsFundo {
  readonly valorAplicado: Decimal
  readonly dataAplicacao: PlainDate
  readonly dataResgate: PlainDate
  readonly indexador: Indexador
  readonly prazoFundo: PrazoFundo
  /** Taxa de administração ao ano (fração). Já embutida no valor da cota. */
  readonly taxaAdmAA: Decimal
  readonly market: MarketData
  readonly calendario: BusinessCalendar
}

export interface ResultadoFundo {
  readonly valorAplicado: Decimal
  readonly valorBrutoSemTaxa: Decimal
  readonly valorBruto: Decimal
  readonly taxaAdm: Decimal
  readonly comeCotasTotal: Decimal
  readonly irResgate: Decimal
  readonly valorLiquido: Decimal
  readonly rendimentoLiquido: Decimal
  readonly cotasFinais: Decimal
  readonly eventos: readonly EventoFluxo[]
  readonly rentabilidadeLiquidaAA252: Decimal
  readonly diasCorridos: number
  readonly diasUteis: number
  readonly procedencia: Procedencia
  readonly aliquotaIRResgate: Decimal
}

/** Datas de come-cotas (último dia útil de maio e novembro) dentro do período. */
export function datasComeCotas(
  inicio: PlainDate,
  fim: PlainDate,
  calendario: BusinessCalendar,
): PlainDate[] {
  const datas: PlainDate[] = []
  for (let ano = inicio.y; ano <= fim.y; ano++) {
    for (const mes of COME_COTAS_RF.meses) {
      const d = calendario.ultimoDiaUtilDoMes(ano, mes)
      // Come-cotas no próprio dia do resgate não antecipa nada: o resgate já tributa.
      if (!antes(d, inicio) && antes(d, fim) && !igual(d, inicio)) datas.push(d)
    }
  }
  return datas
}

/**
 * Simula um fundo de renda fixa com come-cotas.
 *
 * Duas coisas que separam esta implementação de uma planilha:
 *
 * 1. O come-cotas é cobrado em COTAS, não em dinheiro. O valor da cota não muda; a
 *    quantidade é que cai. Deduzir reais do saldo dá o mesmo número final só por
 *    acidente — com aportes ou resgates parciais, diverge.
 *
 * 2. A taxa de administração já está EMBUTIDA no valor da cota, deduzida pro-rata em
 *    dias úteis. Ela não é um débito à parte; é o que faz a cota subir menos.
 *
 * No resgate cobra-se o COMPLEMENTO de IR: a diferença entre a faixa devida pelo prazo
 * total e o que o come-cotas já antecipou. Se a faixa devida for menor que a já paga,
 * não há complemento (nem restituição em dinheiro nesta simulação).
 */
export function simularFundo(args: ArgsFundo): ResultadoFundo {
  const { valorAplicado, dataAplicacao, dataResgate, taxaAdmAA, calendario } = args

  if (antes(dataResgate, dataAplicacao)) {
    throw new RangeError(
      `Resgate (${toISO(dataResgate)}) anterior à aplicação (${toISO(dataAplicacao)}).`,
    )
  }

  const aliqComeCotas =
    args.prazoFundo === 'CURTO' ? COME_COTAS_RF.aliquotaCurto : COME_COTAS_RF.aliquotaLongo

  const eventos: EventoFluxo[] = [
    {
      data: dataAplicacao,
      tipo: 'APLICACAO',
      valor: valorAplicado,
      saldoApos: valorAplicado,
      memoria: `Aplicação de ${brl(valorAplicado)}; cota inicial 1,000000`,
    },
  ]

  // Cota parte de 1 e cresce pelo rendimento líquido de taxa de administração.
  let qtdCotas = valorAplicado // cota inicial = 1
  let valorCota = UM
  // Cota contrafactual sem taxa de administração. É a única forma de isolar o custo
  // da taxa: subtrair "bruto sem taxa − bruto" atribuiria à taxa também o custo de
  // oportunidade do come-cotas (as cotas que saíram deixaram de render), e daria
  // taxa positiva mesmo num fundo com taxa zero.
  let valorCotaSemAdm = UM
  let valorCotaBase = UM // custo médio para fins de come-cotas
  let comeCotasTotal = ZERO
  let projetado = false

  const marcos = [...datasComeCotas(dataAplicacao, dataResgate, calendario), dataResgate]
  let anterior = dataAplicacao

  for (const marco of marcos) {
    const f = calcularFator({
      indexador: args.indexador,
      inicio: anterior,
      fim: marco,
      calendario,
      market: args.market,
    })
    if (f.procedencia === 'PROJETADO') projetado = true

    // A taxa de administração corrói a cota pro-rata em dias úteis.
    const fatorAdm = potencia252(UM.plus(taxaAdmAA), f.diasUteis)
    valorCota = valorCota.times(f.fator).div(fatorAdm)
    valorCotaSemAdm = valorCotaSemAdm.times(f.fator)

    const ehResgate = igual(marco, dataResgate)
    if (!ehResgate) {
      // COME-COTAS: cobrado em cotas.
      const rendimentoPorCota = valorCota.minus(valorCotaBase)
      if (rendimentoPorCota.gt(ZERO)) {
        const baseIR = qtdCotas.times(rendimentoPorCota)
        const ir = emReais(baseIR.times(aliqComeCotas))
        const cotasResgatadas = ir.div(valorCota)
        qtdCotas = qtdCotas.minus(cotasResgatadas)
        comeCotasTotal = comeCotasTotal.plus(ir)
        eventos.push({
          data: marco,
          tipo: 'COME_COTAS',
          valor: ir.negated(),
          saldoApos: emReais(qtdCotas.times(valorCota)),
          memoria:
            `Come-cotas: ${brl(baseIR)} × ${txtPct(aliqComeCotas)}% = ${brl(ir)}, ` +
            `cobrado em ${round(cotasResgatadas, 6)} cotas (a cota não muda, a quantidade cai)`,
        })
        valorCotaBase = valorCota // novo custo base
      } else {
        eventos.push({
          data: marco,
          tipo: 'COME_COTAS',
          valor: ZERO,
          saldoApos: emReais(qtdCotas.times(valorCota)),
          memoria: 'Come-cotas: sem rendimento no período, nada a antecipar',
        })
      }
    }
    anterior = marco
  }

  // --- resgate ----------------------------------------------------------------
  const duTotal = calendario.contarDiasUteis(dataAplicacao, dataResgate)
  const dc = diasCorridos(dataAplicacao, dataResgate)

  const valorBruto = emReais(qtdCotas.times(valorCota))
  // Quanto valeria sem taxa de administração — só para reportar o custo.
  const fatorTotal = calcularFator({
    indexador: args.indexador,
    inicio: dataAplicacao,
    fim: dataResgate,
    calendario,
    market: args.market,
  })
  const valorBrutoSemTaxa = emReais(valorAplicado.times(fatorTotal.fator))

  const aliqPrazo = aliquotaPorPrazo(IR_REGRESSIVO_RF.ir, dc)
  const rendimentoDesdeBase = valorCota.minus(valorCotaBase)
  let irResgate = ZERO
  if (rendimentoDesdeBase.gt(ZERO)) {
    // Complemento sobre o rendimento ainda não tributado, na alíquota do prazo TOTAL.
    irResgate = emReais(qtdCotas.times(rendimentoDesdeBase).times(aliqPrazo))
  }

  // Se a alíquota do prazo é menor que a do come-cotas, o já pago não volta em dinheiro.
  const valorLiquido = valorBruto.minus(irResgate)

  if (irResgate.gt(ZERO)) {
    eventos.push({
      data: dataResgate,
      tipo: 'IR',
      valor: irResgate.negated(),
      saldoApos: valorLiquido,
      memoria:
        `IR no resgate: ${brl(qtdCotas.times(rendimentoDesdeBase))} × ${txtPct(aliqPrazo)}% = ` +
        `${brl(irResgate)} (complemento sobre o rendimento posterior ao último come-cotas)`,
    })
  }
  eventos.push({
    data: dataResgate,
    tipo: 'RESGATE',
    valor: valorLiquido,
    saldoApos: valorLiquido,
    memoria: `Resgate de ${round(qtdCotas, 6)} cotas a ${round(valorCota, 6)} = ${brl(valorLiquido)} líquidos`,
  })

  // O que a taxa custou na posição final de cotas. Zero quando a taxa é zero — o que
  // a subtração "bruto sem taxa − bruto − come-cotas" NÃO garantia.
  const taxaAdm = emReais(qtdCotas.times(valorCotaSemAdm.minus(valorCota)))

  return {
    valorAplicado,
    valorBrutoSemTaxa,
    valorBruto,
    taxaAdm,
    comeCotasTotal,
    irResgate,
    valorLiquido,
    rendimentoLiquido: valorLiquido.minus(valorAplicado),
    cotasFinais: qtdCotas,
    eventos,
    rentabilidadeLiquidaAA252: duTotal > 0 ? anualizar252(valorLiquido.div(valorAplicado), duTotal) : ZERO,
    diasCorridos: dc,
    diasUteis: duTotal,
    procedencia: projetado ? 'PROJETADO' : 'BCB',
    aliquotaIRResgate: aliqPrazo,
  }
}

export { D }

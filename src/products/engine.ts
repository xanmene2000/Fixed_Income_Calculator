import {
  anualizar252,
  anualizar365,
  brl,
  emReais,
  txt,
  txtPct,
  UM,
  ZERO,
  type Decimal,
} from '@core/decimal.js'
import { calendarioPadrao, type BusinessCalendar } from '@core/date/business-calendar.js'
import { antes, diasCorridos, toISO, type PlainDate } from '@core/date/plain-date.js'
import { calcularFator } from '@indexers/compose.js'
import { descreverIndexador } from '@indexers/types.js'
import type { MarketData } from '@market/types.js'
import { aliquotaIREfetiva, aplicarTributos } from '@tax/apply.js'
import type { ContextoFiscal } from '@tax/types.js'
import { simularPoupanca } from './poupanca.js'
import { simularFundo } from './fundos.js'
import {
  SEM_FGC,
  type Aviso,
  type EventoFluxo,
  type Investimento,
  type ResultadoSimulacao,
} from './types.js'

export interface ContextoSimulacao {
  readonly market: MarketData
  readonly calendario?: BusinessCalendar
  /** Resgate antecipado. Ausente = leva até o vencimento. */
  readonly dataResgate?: PlainDate
}

export class SimulacaoInvalidaError extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'SimulacaoInvalidaError'
  }
}

/**
 * Simula um investimento de renda fixa até o resgate.
 *
 * Orquestrador único: calcula o fator do indexador, materializa o rendimento em
 * reais uma única vez e delega TODA a tributação a `aplicarTributos` — que por sua
 * vez é o único ponto onde a ordem IOF→IR existe.
 */
export function simular(inv: Investimento, ctx: ContextoSimulacao): ResultadoSimulacao {
  const calendario = ctx.calendario ?? calendarioPadrao()
  const resgate = ctx.dataResgate ?? inv.dataVencimento

  if (antes(resgate, inv.dataAplicacao)) {
    throw new SimulacaoInvalidaError(
      `Resgate (${toISO(resgate)}) anterior à aplicação (${toISO(inv.dataAplicacao)}).`,
    )
  }
  if (inv.valorAplicado.lte(ZERO)) {
    throw new SimulacaoInvalidaError(`Valor aplicado deve ser positivo: ${txt(inv.valorAplicado)}`)
  }

  // Poupança e fundo têm mecânica própria (aniversário mensal; come-cotas em cotas) e
  // são despachados aqui. O despacho fica no motor, não na UI: a alternativa seria a
  // camada de app "adaptar" um fundo para caber no caminho genérico, e um fundo
  // disfarçado de LCI exibiria "isento de IR" e "FGC" — mentira na cara do usuário.
  if (inv.classe === 'POUPANCA') return simularComoPoupanca(inv, ctx, calendario, resgate)
  if (inv.classe === 'FUNDO') return simularComoFundo(inv, ctx, calendario, resgate)

  const titular = inv.titular ?? 'PF'
  const eventos: EventoFluxo[] = []
  const avisos: Aviso[] = []

  eventos.push({
    data: inv.dataAplicacao,
    tipo: 'APLICACAO',
    valor: inv.valorAplicado,
    saldoApos: inv.valorAplicado,
    memoria: `Aplicação de ${brl(inv.valorAplicado)} em ${descreverIndexador(inv.indexador)}`,
  })

  // --- rendimento: acumula em FATOR, materializa em reais uma vez só -----------
  const f = calcularFator({
    indexador: inv.indexador,
    inicio: inv.dataAplicacao,
    fim: resgate,
    calendario,
    market: ctx.market,
  })

  const valorBruto = emReais(inv.valorAplicado.times(f.fator))
  const rendimentoBruto = valorBruto.minus(inv.valorAplicado)

  eventos.push({
    data: resgate,
    tipo: 'RENDIMENTO',
    valor: rendimentoBruto,
    saldoApos: valorBruto,
    memoria: `${brl(inv.valorAplicado)} × ${f.fator.toDecimalPlaces(9)} = ${brl(valorBruto)} — ${f.memoria}`,
  })

  // --- tributação: ordem IOF → IR travada em apply.ts --------------------------
  const ctxFiscal: ContextoFiscal = {
    classe: inv.classe,
    titular,
    dataAplicacao: inv.dataAplicacao,
    dataFatoGerador: resgate,
    ...(inv.classe === 'DEBENTURE' ? { incentivado: inv.incentivada } : {}),
    ...(inv.classe === 'CRI' || inv.classe === 'CRA' ? { incentivado: inv.incentivado ?? true } : {}),
  }
  const trib = aplicarTributos(rendimentoBruto, ctxFiscal)

  let saldo = valorBruto
  if (trib.iof.gt(ZERO)) {
    saldo = saldo.minus(trib.iof)
    eventos.push({ data: resgate, tipo: 'IOF', valor: trib.iof.negated(), saldoApos: saldo, memoria: trib.memoria[0] ?? '' })
  }
  if (trib.ir.gt(ZERO)) {
    saldo = saldo.minus(trib.ir)
    const mem = trib.memoria.find((m) => m.startsWith('IR:')) ?? ''
    eventos.push({ data: resgate, tipo: 'IR', valor: trib.ir.negated(), saldoApos: saldo, memoria: mem })
  }

  const valorLiquido = inv.valorAplicado.plus(trib.rendimentoLiquido)
  eventos.push({
    data: resgate,
    tipo: 'RESGATE',
    valor: valorLiquido,
    saldoApos: valorLiquido,
    memoria: `Líquido: ${brl(inv.valorAplicado)} + ${brl(trib.rendimentoLiquido)} = ${brl(valorLiquido)}`,
  })

  // --- avisos -----------------------------------------------------------------
  if (f.procedencia === 'PROJETADO') {
    avisos.push({
      tipo: 'PROJECAO',
      severidade: 'INFO',
      mensagem:
        'Resultado projetado: assume a taxa atual constante até o resgate. ' +
        'O rendimento real de um papel pós-fixado só é conhecido no vencimento.',
    })
  }
  if (SEM_FGC.includes(inv.classe)) {
    avisos.push({
      tipo: 'SEM_FGC',
      severidade: 'ATENCAO',
      mensagem: `${inv.classe} não conta com a cobertura do FGC. O risco é do emissor.`,
    })
  }
  if (trib.iof.gt(ZERO)) {
    avisos.push({
      tipo: 'IOF',
      severidade: 'ATENCAO',
      mensagem: `Resgate antes de 30 dias: o IOF consumiu ${brl(trib.iof)} do rendimento.`,
    })
  }

  const dc = diasCorridos(inv.dataAplicacao, resgate)
  const fatorLiquido = valorLiquido.div(inv.valorAplicado)

  return {
    investimento: inv,
    dataInicio: inv.dataAplicacao,
    dataResgate: resgate,
    diasCorridos: dc,
    diasUteis: f.diasUteis,

    valorAplicado: inv.valorAplicado,
    valorBruto,
    rendimentoBruto,
    custos: {
      iof: trib.iof,
      ir: trib.ir,
      comeCotasAcumulado: ZERO,
      custodiaB3: ZERO,
      taxaAdm: ZERO,
      total: trib.iof.plus(trib.ir),
    },
    valorLiquido,
    rendimentoLiquido: trib.rendimentoLiquido,

    rentabilidade: {
      bruta: valorBruto.div(inv.valorAplicado).minus(UM),
      liquida: fatorLiquido.minus(UM),
      liquidaAA252: anualizar252(fatorLiquido, f.diasUteis),
      liquidaAA365: anualizar365(fatorLiquido, dc),
    },
    aliquotaIRNominal: trib.aliquotaIRNominal,
    aliquotaIREfetiva: aliquotaIREfetiva(trib),

    regrasAplicadas: trib.regrasAplicadas,
    eventos,
    avisos,
    procedencia: f.procedencia,
  }
}

/**
 * Poupança normalizada para ResultadoSimulacao.
 *
 * Mantém a classe POUPANCA, então o resolver aplica a isenção da Lei 8.981/1995 e a
 * UI exibe o fundamento legal correto — nada de disfarce.
 */
function simularComoPoupanca(
  inv: Investimento & { classe: 'POUPANCA' },
  ctx: ContextoSimulacao,
  calendario: BusinessCalendar,
  resgate: PlainDate,
): ResultadoSimulacao {
  const p = simularPoupanca({
    valorAplicado: inv.valorAplicado,
    dataAplicacao: inv.dataAplicacao,
    dataResgate: resgate,
    market: ctx.market,
  })

  const eventos: EventoFluxo[] = [
    {
      data: inv.dataAplicacao,
      tipo: 'APLICACAO',
      valor: inv.valorAplicado,
      saldoApos: inv.valorAplicado,
      memoria: `Depósito de ${brl(inv.valorAplicado)} na poupança`,
    },
    ...p.aniversarios.map((a) => ({
      data: a.data,
      tipo: 'RENDIMENTO' as const,
      valor: a.rendimento,
      saldoApos: a.saldoDepois,
      memoria: a.memoria,
    })),
    {
      data: resgate,
      tipo: 'RESGATE' as const,
      valor: p.valorFinal,
      saldoApos: p.valorFinal,
      memoria: `Resgate de ${brl(p.valorFinal)} — isento de IR (Lei 8.981/1995, art. 68, II)`,
    },
  ]

  const avisos: Aviso[] = []
  if (p.procedencia === 'PROJETADO') {
    avisos.push({
      tipo: 'PROJECAO',
      severidade: 'INFO',
      mensagem: 'Resultado projetado: assume a Selic e a TR atuais constantes até o resgate.',
    })
  }
  if (p.diasPerdidos > 0) {
    avisos.push({
      tipo: 'CARENCIA',
      severidade: 'ATENCAO',
      mensagem:
        `A poupança só rende no aniversário mensal. Os últimos ${p.diasPerdidos} dias não ` +
        'renderam nada — resgatar depois do próximo aniversário mudaria o resultado.',
    })
  }

  const du = calendario.contarDiasUteis(inv.dataAplicacao, resgate)
  const fator = p.valorFinal.div(inv.valorAplicado)

  return {
    investimento: inv,
    dataInicio: inv.dataAplicacao,
    dataResgate: resgate,
    diasCorridos: p.diasCorridos,
    diasUteis: du,
    valorAplicado: inv.valorAplicado,
    valorBruto: p.valorFinal,
    rendimentoBruto: p.rendimento,
    custos: { iof: ZERO, ir: ZERO, comeCotasAcumulado: ZERO, custodiaB3: ZERO, taxaAdm: ZERO, total: ZERO },
    valorLiquido: p.valorFinal,
    rendimentoLiquido: p.rendimento,
    rentabilidade: {
      bruta: fator.minus(UM),
      liquida: fator.minus(UM),
      liquidaAA252: anualizar252(fator, du),
      liquidaAA365: p.rentabilidadeAA365,
    },
    aliquotaIRNominal: ZERO,
    aliquotaIREfetiva: ZERO,
    regrasAplicadas: [
      {
        id: 'ISENCAO_POUPANCA_PF',
        fundamentoLegal: 'Lei 8.981/1995, art. 68, II',
        descricao: 'Isenta de Imposto de Renda',
      },
    ],
    eventos,
    avisos,
    procedencia: p.procedencia,
  }
}

/** Fundo normalizado para ResultadoSimulacao, preservando come-cotas e taxa de administração. */
function simularComoFundo(
  inv: Investimento & { classe: 'FUNDO' },
  ctx: ContextoSimulacao,
  calendario: BusinessCalendar,
  resgate: PlainDate,
): ResultadoSimulacao {
  const f = simularFundo({
    valorAplicado: inv.valorAplicado,
    dataAplicacao: inv.dataAplicacao,
    dataResgate: resgate,
    indexador: inv.indexador,
    prazoFundo: inv.prazoFundo,
    taxaAdmAA: inv.taxaAdmAA,
    market: ctx.market,
    calendario,
  })

  const avisos: Aviso[] = [
    { tipo: 'SEM_FGC', severidade: 'ATENCAO', mensagem: 'Fundos não contam com a cobertura do FGC.' },
  ]
  if (f.procedencia === 'PROJETADO') {
    avisos.push({
      tipo: 'PROJECAO',
      severidade: 'INFO',
      mensagem: 'Resultado projetado: assume a taxa atual constante até o resgate.',
    })
  }
  if (f.comeCotasTotal.gt(ZERO)) {
    avisos.push({
      tipo: 'IOF',
      severidade: 'INFO',
      mensagem:
        `O come-cotas antecipou ${brl(f.comeCotasTotal)} de IR em maio e novembro. ` +
        'Esse dinheiro sai do fundo antes do resgate e deixa de render.',
    })
  }

  const fator = f.valorLiquido.div(inv.valorAplicado)
  const total = f.comeCotasTotal.plus(f.irResgate).plus(f.taxaAdm)

  return {
    investimento: inv,
    dataInicio: inv.dataAplicacao,
    dataResgate: resgate,
    diasCorridos: f.diasCorridos,
    diasUteis: f.diasUteis,
    valorAplicado: inv.valorAplicado,
    valorBruto: f.valorBrutoSemTaxa,
    rendimentoBruto: f.valorBrutoSemTaxa.minus(inv.valorAplicado),
    custos: {
      iof: ZERO,
      ir: f.irResgate,
      comeCotasAcumulado: f.comeCotasTotal,
      custodiaB3: ZERO,
      taxaAdm: f.taxaAdm,
      total,
    },
    valorLiquido: f.valorLiquido,
    rendimentoLiquido: f.rendimentoLiquido,
    rentabilidade: {
      bruta: f.valorBrutoSemTaxa.div(inv.valorAplicado).minus(UM),
      liquida: fator.minus(UM),
      liquidaAA252: f.rentabilidadeLiquidaAA252,
      liquidaAA365: anualizar365(fator, f.diasCorridos),
    },
    aliquotaIRNominal: f.aliquotaIRResgate,
    aliquotaIREfetiva: f.rendimentoLiquido.gt(ZERO)
      ? f.comeCotasTotal.plus(f.irResgate).div(f.valorBrutoSemTaxa.minus(inv.valorAplicado))
      : ZERO,
    regrasAplicadas: [
      {
        id: 'IR_FUNDO_RF_COME_COTAS',
        fundamentoLegal: 'Lei 11.033/2004, art. 1º; IN RFB 1.585/2015, art. 9º',
        descricao: `IR de ${txtPct(f.aliquotaIRResgate)}% no resgate, com come-cotas antecipado em maio e novembro`,
      },
    ],
    eventos: f.eventos,
    avisos,
    procedencia: f.procedencia,
  }
}

/** Reexporta o Decimal para quem monta investimentos sem importar o core. */
export type { Decimal }

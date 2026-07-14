import { D, potencia252, round, UM, type Decimal } from '@core/decimal.js'
import type { BusinessCalendar } from '@core/date/business-calendar.js'
import { addMonths, antes, pd, type PlainDate } from '@core/date/plain-date.js'
import type { MarketData, Procedencia } from '@market/types.js'

/** Dia de aniversário do IPCA na convenção ANBIMA/Tesouro. */
export const DIA_ANIVERSARIO_IPCA = 15

export interface FatorIPCA {
  readonly fator: Decimal
  readonly procedencia: Procedencia
  readonly memoria: string
}

/** O aniversário do IPCA (dia 15) do mês da data, ou do mês anterior se ainda não chegou. */
export function aniversarioIPCAVigente(data: PlainDate): PlainDate {
  const desteMes = pd(data.y, data.m, DIA_ANIVERSARIO_IPCA)
  return antes(data, desteMes) ? addMonths(desteMes, -1) : desteMes
}

/**
 * Fator do IPCA acumulado entre duas datas, com pro-rata nas pontas.
 *
 * Convenção ANBIMA: o IPCA capitaliza em ciclos que vão do dia 15 ao dia 15. Dentro
 * de um ciclo, a variação do mês é distribuída pro-rata em DIAS ÚTEIS:
 *
 *   fatorParcial = (1 + IPCA_mês)^(dup/dut)
 *
 *   dup = dias úteis do dia 15 (inclusive) até a data (exclusive)
 *   dut = dias úteis do dia 15 até o dia 15 do mês seguinte
 *
 * Note que o expoente é dup/dut, e NÃO du/252: dentro de um mês o IPCA não é
 * anualizado, é rateado. Usar 252 aqui inflaria a inflação em ordens de grandeza.
 */
export function fatorIPCA(
  market: MarketData,
  calendario: BusinessCalendar,
  inicio: PlainDate,
  fim: PlainDate,
): FatorIPCA {
  if (!antes(inicio, fim)) {
    return { fator: UM, procedencia: 'INFORMADO', memoria: 'Sem período' }
  }

  let acumulado = UM
  let projetado = false
  let observado = false
  let ciclos = 0

  // Percorre ciclo a ciclo (dia 15 -> dia 15), cobrindo pontas parciais.
  let cicloInicio = aniversarioIPCAVigente(inicio)
  while (antes(cicloInicio, fim)) {
    const cicloFim = addMonths(cicloInicio, 1)

    // O IPCA do ciclo que começa em 15/mm é o IPCA divulgado para o mês mm.
    const cot = market.ipcaDoMes(cicloInicio)
    if (cot.procedencia === 'PROJETADO') projetado = true
    else observado = true

    const dut = calendario.contarDiasUteis(cicloInicio, cicloFim)
    // Recorta o ciclo pelo período pedido: a primeira e a última ponta são parciais.
    const de = antes(cicloInicio, inicio) ? inicio : cicloInicio
    const ate = antes(fim, cicloFim) ? fim : cicloFim
    const dup = calendario.contarDiasUteis(de, ate)

    if (dup > 0 && dut > 0) {
      acumulado = acumulado.times(
        dup === dut
          ? UM.plus(cot.valor) // ciclo cheio: sem pro-rata
          : UM.plus(cot.valor).pow(D(dup).div(dut)),
      )
      ciclos++
    }
    cicloInicio = cicloFim
  }

  return {
    fator: acumulado,
    procedencia: projetado ? 'PROJETADO' : observado ? 'BCB' : 'INFORMADO',
    memoria: `IPCA acumulado em ${ciclos} ciclo(s) de aniversário (dia 15), pro-rata em dias úteis`,
  }
}

/**
 * Fator de um papel IPCA + spread.
 *
 *   fator = fatorIPCA × (1 + spread)^(du/252)
 *
 * MULTIPLICATIVO, não aditivo: "IPCA + 6%" com IPCA de 4% rende 10,24% no ano, não 10%.
 */
export function fatorIPCAMaisSpread(
  market: MarketData,
  calendario: BusinessCalendar,
  inicio: PlainDate,
  fim: PlainDate,
  spreadAA: Decimal,
): FatorIPCA {
  const ipca = fatorIPCA(market, calendario, inicio, fim)
  const du = calendario.contarDiasUteis(inicio, fim)
  const fatorJuros = potencia252(UM.plus(spreadAA), du)
  return {
    fator: ipca.fator.times(fatorJuros),
    procedencia: ipca.procedencia,
    memoria: `${ipca.memoria} × (1 + ${spreadAA.times(100).toDecimalPlaces(4)}%)^(${du}/252)`,
  }
}

/**
 * VNA de um título indexado ao IPCA, a partir de um VNA-base conhecido.
 *
 * Deliberadamente ancorado num VNA publicado em vez de reconstruído desde 15/07/2000:
 * reconstruir exigiria a série completa do IPCA desde 2000 e acumularia erro de
 * arredondamento em 25 anos de capitalização. Quem chama informa o último VNA oficial
 * (ANBIMA/Tesouro publicam diariamente) e o motor projeta dali para frente.
 *
 * VNA arredondado em 6 casas, como na convenção.
 */
export function calcularVNA(args: {
  readonly vnaBase: Decimal
  readonly dataBase: PlainDate
  readonly dataAlvo: PlainDate
  readonly market: MarketData
  readonly calendario: BusinessCalendar
}): { vna: Decimal; procedencia: Procedencia } {
  const f = fatorIPCA(args.market, args.calendario, args.dataBase, args.dataAlvo)
  return { vna: round(args.vnaBase.times(f.fator), 6), procedencia: f.procedencia }
}

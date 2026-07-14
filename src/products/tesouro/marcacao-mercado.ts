import { anualizar252, brl, D, txt, UM, ZERO, type Decimal } from '@core/decimal.js'
import type { BusinessCalendar } from '@core/date/business-calendar.js'
import { toISO, type PlainDate } from '@core/date/plain-date.js'
import { calcularDuration, variacaoEstimada, type Duration } from './duration.js'
import { precificar } from './pricing.js'
import type { TituloTesouro } from './titulos.js'

export interface CenarioTaxa {
  readonly taxaAA: Decimal
  readonly pu: Decimal
  readonly resultadoVsContratada: Decimal
}

export interface ResultadoMarcacao {
  readonly puCompra: Decimal
  readonly puVenda: Decimal
  /** PU na data da venda SE a taxa não tivesse mudado. A fronteira entre os dois efeitos. */
  readonly puVendaSemMudancaDeTaxa: Decimal
  readonly taxaCompraAA: Decimal
  readonly taxaVendaAA: Decimal
  readonly deltaTaxa: Decimal
  readonly duration: Duration

  /**
   * Resultado total = carrego + efeito da marcação.
   *
   * Decompor não é preciosismo: o total sozinho engana. Um título pode subir de preço
   * mesmo com a taxa em alta, porque o carrego de um ano supera a marcação — e aí o
   * usuário conclui que "marcação a mercado não existe". Separados, cada efeito fica visível.
   */
  readonly resultadoBruto: Decimal
  /** O que o tempo rendeu, na taxa contratada. Sempre positivo em taxa positiva. */
  readonly carrego: Decimal
  /** O que a MUDANÇA de taxa custou ou rendeu. Negativo quando a taxa sobe. */
  readonly efeitoMarcacao: Decimal
  readonly variacaoPercentual: Decimal
  /** Aproximação do EFEITO MARCAÇÃO por duration; diverge quanto maior o Δtaxa. */
  readonly impactoEstimadoPorDuration: Decimal
  readonly taxaRealizadaAA: Decimal
  /** O cenário alternativo: carregar até o vencimento na taxa contratada. */
  readonly carregarAteVencimento: {
    readonly valorNoVencimento: Decimal
    readonly taxaContratadaAA: Decimal
  }
  /** Tabela de cenários. É didática: mostra que o preço depende da taxa de saída. */
  readonly sensibilidade: readonly CenarioTaxa[]
  /** Explicação em português — o texto que desfaz o pânico do "perdi dinheiro". */
  readonly explicacao: string
}

export interface ArgsMarcacao {
  readonly titulo: TituloTesouro
  readonly quantidade: Decimal
  readonly taxaCompraAA: Decimal
  readonly dataCompra: PlainDate
  readonly dataVenda: PlainDate
  readonly taxaVendaAA: Decimal
  readonly calendario: BusinessCalendar
  readonly vna?: Decimal
  readonly vnaVenda?: Decimal
}

/**
 * Marcação a mercado de um título do Tesouro.
 *
 * A pergunta que isto responde não é "quanto vale hoje?", e sim "se eu vender hoje,
 * ganho ou perco em relação a segurar?". Por isso o resultado sempre traz o cenário
 * de carregar até o vencimento ao lado: sem ele, o número isolado assusta sem informar.
 */
export function marcarAMercado(args: ArgsMarcacao): ResultadoMarcacao {
  const { titulo, quantidade, taxaCompraAA, dataCompra, dataVenda, taxaVendaAA, calendario } = args

  const vnaCompra = args.vna
  const vnaVenda = args.vnaVenda ?? args.vna

  const compra = precificar({
    titulo,
    taxaAA: taxaCompraAA,
    liquidacao: dataCompra,
    calendario,
    ...(vnaCompra !== undefined ? { vna: vnaCompra } : {}),
  })
  const venda = precificar({
    titulo,
    taxaAA: taxaVendaAA,
    liquidacao: dataVenda,
    calendario,
    ...(vnaVenda !== undefined ? { vna: vnaVenda } : {}),
  })
  // Contrafactual: o preço na data da venda se a taxa tivesse ficado parada.
  // É o que separa o efeito do TEMPO do efeito da TAXA.
  const vendaSemMudanca = precificar({
    titulo,
    taxaAA: taxaCompraAA,
    liquidacao: dataVenda,
    calendario,
    ...(vnaVenda !== undefined ? { vna: vnaVenda } : {}),
  })

  const duration = calcularDuration(vendaSemMudanca.fluxos, taxaCompraAA)
  const deltaTaxa = taxaVendaAA.minus(taxaCompraAA)

  const resultadoBruto = venda.pu.minus(compra.pu).times(quantidade)
  const carrego = vendaSemMudanca.pu.minus(compra.pu).times(quantidade)
  const efeitoMarcacao = venda.pu.minus(vendaSemMudanca.pu).times(quantidade)
  const variacaoPercentual = compra.pu.gt(ZERO) ? venda.pu.div(compra.pu).minus(UM) : ZERO

  const duCarregado = calendario.contarDiasUteis(dataCompra, dataVenda)
  const taxaRealizadaAA =
    duCarregado > 0 && compra.pu.gt(ZERO)
      ? anualizar252(venda.pu.div(compra.pu), duCarregado)
      : ZERO

  // Cenários: −2, −1, contratada, +1, +2 pontos percentuais.
  const sensibilidade: CenarioTaxa[] = [-2, -1, 0, 1, 2].map((pp) => {
    const taxa = taxaCompraAA.plus(pontosPercentuais(pp))
    const p = precificar({
      titulo,
      taxaAA: taxa,
      liquidacao: dataVenda,
      calendario,
      ...(vnaVenda !== undefined ? { vna: vnaVenda } : {}),
    })
    return {
      taxaAA: taxa,
      pu: p.pu,
      resultadoVsContratada: p.pu.minus(compra.pu).times(quantidade),
    }
  })

  return {
    puCompra: compra.pu,
    puVenda: venda.pu,
    puVendaSemMudancaDeTaxa: vendaSemMudanca.pu,
    taxaCompraAA,
    taxaVendaAA,
    deltaTaxa,
    duration,
    resultadoBruto,
    carrego,
    efeitoMarcacao,
    variacaoPercentual,
    // Aproxima o EFEITO MARCAÇÃO (não o resultado total): parte do preço sem mudança
    // de taxa e aplica só o choque de taxa.
    impactoEstimadoPorDuration: variacaoEstimada(duration, deltaTaxa)
      .times(vendaSemMudanca.pu)
      .times(quantidade),
    taxaRealizadaAA,
    carregarAteVencimento: {
      valorNoVencimento: quantidade.times(1000),
      taxaContratadaAA: taxaCompraAA,
    },
    sensibilidade,
    explicacao: explicar(taxaCompraAA, taxaVendaAA, carrego, efeitoMarcacao, titulo.vencimento),
  }
}

/** Pontos percentuais para fração: 1 p.p. = 0,01. */
const pontosPercentuais = (pp: number): Decimal => D(pp).div(100)

/**
 * O parágrafo mais importante do app.
 *
 * "Perdi dinheiro no Tesouro Direto?!" é o maior mal-entendido do investidor
 * brasileiro. Ver o número negativo sem esta explicação faz gente vender no pior
 * momento, justamente realizando a perda que não precisava existir.
 */
function explicar(
  taxaCompra: Decimal,
  taxaVenda: Decimal,
  carrego: Decimal,
  efeitoMarcacao: Decimal,
  vencimento: PlainDate,
): string {
  const delta = taxaVenda.minus(taxaCompra)
  const pp = txt(delta.abs().times(100), 2).replace('.', ',')
  const contratada = txt(taxaCompra.times(100), 2).replace('.', ',')
  const venc = toISO(vencimento).split('-').reverse().join('/')

  if (delta.isZero()) {
    return (
      `A taxa de mercado está igual à que você contratou (${contratada}% a.a.), ` +
      `então vender hoje ou carregar até ${venc} dá no mesmo: ` +
      `o título rendeu ${brl(carrego)} só com a passagem do tempo.`
    )
  }

  const sentido = delta.gt(ZERO)
    ? `A taxa subiu ${pp} p.p. desde a compra, então seu título vale menos hoje: ` +
      `a marcação a mercado tirou ${brl(efeitoMarcacao.abs())}.`
    : `A taxa caiu ${pp} p.p. desde a compra, então seu título vale mais hoje: ` +
      `a marcação a mercado somou ${brl(efeitoMarcacao)}.`

  // Aqui mora o mal-entendido: o carrego pode superar a marcação e o preço subir mesmo
  // com a taxa em alta. Dizer os dois números separados é o que evita a leitura errada.
  const composicao =
    `Ao mesmo tempo, o tempo decorrido rendeu ${brl(carrego)}, ` +
    `então o efeito líquido de vender hoje é ${brl(carrego.plus(efeitoMarcacao))}.`

  const fecho = delta.gt(ZERO)
    ? `Se levar até ${venc}, você recebe os ${contratada}% a.a. contratados e a marcação a mercado não afeta nada.`
    : `Se preferir, pode carregar até ${venc} e receber os ${contratada}% a.a. contratados.`

  return `${sentido} ${composicao} ${fecho}`
}

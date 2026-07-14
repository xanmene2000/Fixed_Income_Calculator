import { CEM, D, round, trunc, UM, type Decimal } from '@core/decimal.js'
import type { BusinessCalendar } from '@core/date/business-calendar.js'
import { addMonths, antes, igual, type PlainDate } from '@core/date/plain-date.js'
import { CUPOM_AA, VALOR_NOMINAL, type CodigoTitulo, type TituloTesouro } from './titulos.js'

export interface FluxoDescontado {
  readonly data: PlainDate
  readonly diasUteis: number
  readonly valorFuturo: Decimal
  readonly valorPresente: Decimal
}

export interface PrecificacaoTesouro {
  readonly pu: Decimal
  /** Cotação em % do VNA. Só significa algo para LFT e NTN-B. */
  readonly cotacao?: Decimal
  readonly fluxos: readonly FluxoDescontado[]
  readonly diasUteis: number
  readonly memoria: string
}

/**
 * Fator de desconto (1 + i)^(du/252).
 * Base 252 dias úteis: é a convenção de toda a curva de juros brasileira.
 */
const desconto = (taxa: Decimal, du: number): Decimal => UM.plus(taxa).pow(D(du).div(252))

/**
 * Cupom semestral efetivo a partir da taxa anual.
 *
 *   c = (1 + cupomAA)^(1/2) − 1
 *
 * NTN-F: (1,10)^0,5 − 1 = 4,880885% => R$ 48,80885 por título
 * NTN-B: (1,06)^0,5 − 1 = 2,956301% => aplicado sobre o VNA
 *
 * Truncado na 6ª casa do percentual (8ª da fração), como na convenção ANBIMA.
 */
export function taxaCupomSemestral(cupomAA: Decimal): Decimal {
  return trunc(UM.plus(cupomAA).pow(D('0.5')).minus(UM), 8)
}

/**
 * Datas de pagamento de cupom, retroagindo semestralmente a partir do vencimento.
 *
 * Só entram os cupons posteriores à liquidação: quem compra hoje não recebe o cupom
 * que já passou. Retroagir do vencimento (em vez de avançar da emissão) é o que
 * garante que o último cupom caia exatamente no vencimento.
 */
export function datasDeCupom(vencimento: PlainDate, liquidacao: PlainDate): PlainDate[] {
  const datas: PlainDate[] = []
  let d = vencimento
  while (!antes(d, liquidacao)) {
    if (!igual(d, liquidacao)) datas.push(d)
    d = addMonths(d, -6)
  }
  return datas.reverse()
}

export interface ArgsPrecificacao {
  readonly titulo: TituloTesouro
  /** Taxa anual contratada (fração: 0,1371 = 13,71% a.a.). */
  readonly taxaAA: Decimal
  /** Data de referência do preço. */
  readonly liquidacao: PlainDate
  readonly calendario: BusinessCalendar
  /** Obrigatório para NTN-B/NTN-B Principal (IPCA) e LFT (Selic). */
  readonly vna?: Decimal
}

/**
 * Preço unitário de um título do Tesouro.
 *
 * A convenção de dias úteis usada aqui — [liquidação, vencimento) — foi VERIFICADA
 * contra o arquivo oficial "Preços e Taxas do Tesouro Direto", e não assumida:
 * ver tests/golden/tesouro-oficial.test.ts, que confere PU real ao centavo.
 */
export function precificar(args: ArgsPrecificacao): PrecificacaoTesouro {
  const { titulo, taxaAA, liquidacao, calendario } = args
  const du = calendario.contarDiasUteis(liquidacao, titulo.vencimento)

  switch (titulo.codigo) {
    case 'LTN':
      return precificarZeroCupom(args, du, VALOR_NOMINAL)

    case 'NTN-B_PRINCIPAL': {
      const vna = exigirVNA(args, 'NTN-B_PRINCIPAL')
      // Cotação TRUNCADA em 4 casas ANTES de multiplicar pelo VNA. Arredondar aqui
      // erra centavos no PU — é a metodologia, não uma escolha.
      const cotacao = trunc(CEM.div(desconto(taxaAA, du)), 4)
      const pu = trunc(vna.times(cotacao).div(CEM), 2)
      return {
        pu,
        cotacao,
        diasUteis: du,
        fluxos: [{ data: titulo.vencimento, diasUteis: du, valorFuturo: vna, valorPresente: pu }],
        memoria: `Cotação = 100/(1+${pct(taxaAA)})^(${du}/252) = ${cotacao} (truncada em 4 casas); PU = VNA ${vna} × ${cotacao}/100`,
      }
    }

    case 'LFT': {
      const vna = exigirVNA(args, 'LFT')
      // O ágio/deságio da LFT é pequeno (±0,05%) mas existe: não assuma cotação 100.
      const cotacao = trunc(CEM.div(desconto(taxaAA, du)), 4)
      const pu = trunc(vna.times(cotacao).div(CEM), 2)
      return {
        pu,
        cotacao,
        diasUteis: du,
        fluxos: [{ data: titulo.vencimento, diasUteis: du, valorFuturo: vna, valorPresente: pu }],
        memoria: `Cotação = 100/(1+${pct(taxaAA)})^(${du}/252) = ${cotacao}; PU = VNA ${vna} × ${cotacao}/100`,
      }
    }

    case 'NTN-F':
      return precificarComCupom(args, du, VALOR_NOMINAL, CUPOM_AA['NTN-F']!, false)

    case 'NTN-B': {
      const vna = exigirVNA(args, 'NTN-B')
      return precificarComCupom(args, du, vna, CUPOM_AA['NTN-B']!, true)
    }
  }
}

function precificarZeroCupom(
  args: ArgsPrecificacao,
  du: number,
  nominal: Decimal,
): PrecificacaoTesouro {
  const pu = round(nominal.div(desconto(args.taxaAA, du)), 2)
  return {
    pu,
    diasUteis: du,
    fluxos: [
      { data: args.titulo.vencimento, diasUteis: du, valorFuturo: nominal, valorPresente: pu },
    ],
    memoria: `PU = ${nominal}/(1 + ${pct(args.taxaAA)})^(${du}/252) = ${pu}`,
  }
}

/**
 * Título com cupom semestral.
 *
 * Para NTN-F o fluxo é em reais; para NTN-B é em cotação (% do VNA), que só depois
 * é multiplicada pelo VNA — por isso `viaCotacao`.
 */
function precificarComCupom(
  args: ArgsPrecificacao,
  duFinal: number,
  base: Decimal,
  cupomAA: Decimal,
  viaCotacao: boolean,
): PrecificacaoTesouro {
  const { titulo, taxaAA, liquidacao, calendario } = args
  const c = taxaCupomSemestral(cupomAA)
  const datas = datasDeCupom(titulo.vencimento, liquidacao)

  const unidade = viaCotacao ? UM : VALOR_NOMINAL
  const cupom = viaCotacao ? c : trunc(VALOR_NOMINAL.times(c), 5)

  const fluxos: FluxoDescontado[] = []
  let soma = D(0)

  for (const data of datas) {
    // O desconto usa a data TEÓRICA do cupom; o pagamento é que anda para o próximo
    // dia útil se cair em feriado.
    const duCupom = calendario.contarDiasUteis(liquidacao, data)
    const ehUltimo = igual(data, titulo.vencimento)
    const vf = ehUltimo ? cupom.plus(unidade) : cupom
    const vp = vf.div(desconto(taxaAA, duCupom))
    soma = soma.plus(vp)
    fluxos.push({ data, diasUteis: duCupom, valorFuturo: vf, valorPresente: vp })
  }

  if (viaCotacao) {
    const cotacao = trunc(soma.times(CEM), 4)
    const pu = trunc(base.times(cotacao).div(CEM), 2)
    return {
      pu,
      cotacao,
      diasUteis: duFinal,
      fluxos: fluxos.map((f) => ({ ...f, valorPresente: trunc(f.valorPresente.times(base), 2) })),
      memoria: `Cotação = Σ fluxos descontados × 100 = ${cotacao} (${datas.length} cupons de ${pct(c)}); PU = VNA ${base} × ${cotacao}/100`,
    }
  }

  const pu = round(soma, 2)
  return {
    pu,
    diasUteis: duFinal,
    fluxos,
    memoria: `PU = Σ ${datas.length} cupons de ${cupom} + principal, descontados a ${pct(taxaAA)}`,
  }
}

function exigirVNA(args: ArgsPrecificacao, codigo: CodigoTitulo): Decimal {
  if (args.vna === undefined) {
    throw new Error(`${codigo} exige VNA. Calcule-o antes com vna.ts.`)
  }
  return args.vna
}

const pct = (v: Decimal): string => `${v.times(100).toDecimalPlaces(6).toString()}%`

import { brl, D, ZERO, type Decimal } from '@core/decimal.js'
import type { ClasseProduto } from '@tax/types.js'

/** Teto do FGC por CPF e por instituição. */
export const TETO_POR_INSTITUICAO = D(250_000)
/** Teto global por CPF numa janela de 4 anos. */
export const TETO_GLOBAL_4_ANOS = D(1_000_000)

/** Produtos cobertos pelo FGC. Tesouro não é FGC — é risco soberano, ainda menor. */
const COBERTOS: readonly ClasseProduto[] = ['CDB', 'RDB', 'LC', 'LCI', 'LCA', 'POUPANCA']

export interface CoberturaFGC {
  readonly coberto: boolean
  readonly valorCoberto: Decimal
  readonly valorDescoberto: Decimal
  readonly aviso?: string
}

export interface ArgsFGC {
  readonly classe: ClasseProduto
  /** Valor projetado no vencimento: é ele que precisa caber no teto, não o aportado. */
  readonly valorNoVencimento: Decimal
  /** Quanto o CPF já tem na MESMA instituição. */
  readonly outrosNaInstituicao?: Decimal
}

/**
 * Cobertura do FGC de um investimento.
 *
 * Duas sutilezas que mudam a resposta:
 *
 * 1. O teto vale para o valor NO VENCIMENTO (principal + juros), não para o aportado.
 *    Quem aplica R$ 240 mil por dois anos estoura o teto antes de vencer, e a parte
 *    que passa de R$ 250 mil não tem garantia nenhuma.
 *
 * 2. O teto é por CPF e por INSTITUIÇÃO — dois CDBs do mesmo banco somam. Por isso
 *    `outrosNaInstituicao` existe: sem ele o motor daria cobertura em dobro.
 *
 * Tesouro Direto não entra: não é FGC, é risco soberano — e não faz sentido avisar
 * "sem garantia" para o ativo mais seguro do país.
 */
export function coberturaFGC(args: ArgsFGC): CoberturaFGC {
  if (!COBERTOS.includes(args.classe)) {
    return {
      coberto: false,
      valorCoberto: ZERO,
      valorDescoberto: args.valorNoVencimento,
      aviso:
        args.classe === 'TESOURO'
          ? 'Tesouro Direto não tem FGC porque não precisa: o risco é do Tesouro Nacional, ' +
            'considerado o menor risco de crédito do país.'
          : `${args.classe} não conta com a cobertura do FGC. Em caso de calote do emissor, ` +
            'não há garantia — avalie o risco de crédito.',
    }
  }

  const totalNaInstituicao = args.valorNoVencimento.plus(args.outrosNaInstituicao ?? ZERO)
  if (totalNaInstituicao.lte(TETO_POR_INSTITUICAO)) {
    return { coberto: true, valorCoberto: args.valorNoVencimento, valorDescoberto: ZERO }
  }

  const excedente = totalNaInstituicao.minus(TETO_POR_INSTITUICAO)
  const descoberto = excedente.gt(args.valorNoVencimento) ? args.valorNoVencimento : excedente
  const coberto = args.valorNoVencimento.minus(descoberto)

  return {
    coberto: coberto.gt(ZERO),
    valorCoberto: coberto,
    valorDescoberto: descoberto,
    aviso:
      `No vencimento você terá ${fmt(totalNaInstituicao)} nesta instituição, acima do teto do ` +
      `FGC de ${fmt(TETO_POR_INSTITUICAO)} por CPF. ${fmt(descoberto)} ficam sem garantia. ` +
      'O teto vale para o valor final, não para o aportado.',
  }
}

const fmt = brl

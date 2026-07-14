import type { Decimal } from '@core/decimal.js'
import type { PlainDate } from '@core/date/plain-date.js'
import type { Indexador } from '@indexers/types.js'
import type { ClasseProduto, RegraAplicada, Titular } from '@tax/types.js'
import type { Procedencia } from '@market/types.js'

export interface ProdutoBase {
  readonly id: string
  readonly apelido?: string
  readonly valorAplicado: Decimal
  readonly dataAplicacao: PlainDate
  readonly dataVencimento: PlainDate
  readonly titular?: Titular
}

export type Investimento =
  | (ProdutoBase & { readonly classe: 'CDB' | 'RDB' | 'LC'; readonly indexador: Indexador })
  | (ProdutoBase & { readonly classe: 'LCI' | 'LCA'; readonly indexador: Indexador })
  | (ProdutoBase & {
      readonly classe: 'CRI' | 'CRA'
      readonly indexador: Indexador
      readonly incentivado?: boolean
    })
  | (ProdutoBase & {
      readonly classe: 'DEBENTURE'
      readonly indexador: Indexador
      /** Lei 12.431/2011. Inverte a tributação — é o campo mais caro de errar. */
      readonly incentivada: boolean
    })
  /** Sem indexador: a remuneração é a regra da Lei 12.703/2012, não um contrato. */
  | (ProdutoBase & { readonly classe: 'POUPANCA' })
  | (ProdutoBase & {
      readonly classe: 'FUNDO'
      readonly indexador: Indexador
      readonly prazoFundo: 'CURTO' | 'LONGO'
      readonly taxaAdmAA: Decimal
    })

/** Nem todo investimento tem indexador contratado — a poupança não tem. */
export const indexadorDe = (i: Investimento): Indexador =>
  i.classe === 'POUPANCA' ? { tipo: 'POUPANCA' } : i.indexador

export type SeveridadeAviso = 'INFO' | 'ATENCAO'

export interface Aviso {
  readonly tipo: 'PROJECAO' | 'SEM_FGC' | 'CARENCIA' | 'IOF'
  readonly severidade: SeveridadeAviso
  readonly mensagem: string
}

export type TipoEvento =
  | 'APLICACAO' | 'RENDIMENTO' | 'IOF' | 'IR' | 'COME_COTAS'
  | 'CUSTODIA_B3' | 'TAXA_ADM' | 'CUPOM' | 'RESGATE'

/**
 * Uma linha do extrato da simulação.
 *
 * `memoria` carrega a fórmula em texto e não é luxo: o usuário audita o resultado
 * contra o extrato do banco, e sem ela cada divergência de centavos vira horas de
 * investigação.
 */
export interface EventoFluxo {
  readonly data: PlainDate
  readonly tipo: TipoEvento
  readonly valor: Decimal
  readonly saldoApos: Decimal
  readonly memoria: string
}

export interface Custos {
  readonly iof: Decimal
  readonly ir: Decimal
  readonly comeCotasAcumulado: Decimal
  readonly custodiaB3: Decimal
  readonly taxaAdm: Decimal
  readonly total: Decimal
}

export interface Rentabilidade {
  readonly bruta: Decimal
  readonly liquida: Decimal
  readonly liquidaAA252: Decimal
  readonly liquidaAA365: Decimal
  /** Quanto do CDI o resultado LÍQUIDO representa. É a métrica do comparador. */
  readonly percentualCdiEquivalente?: Decimal
}

export interface ResultadoSimulacao {
  readonly investimento: Investimento
  readonly dataInicio: PlainDate
  readonly dataResgate: PlainDate
  readonly diasCorridos: number
  readonly diasUteis: number

  readonly valorAplicado: Decimal
  readonly valorBruto: Decimal
  readonly rendimentoBruto: Decimal
  readonly custos: Custos
  readonly valorLiquido: Decimal
  readonly rendimentoLiquido: Decimal

  readonly rentabilidade: Rentabilidade
  readonly aliquotaIRNominal: Decimal
  readonly aliquotaIREfetiva: Decimal

  readonly regrasAplicadas: readonly RegraAplicada[]
  readonly eventos: readonly EventoFluxo[]
  readonly avisos: readonly Aviso[]
  readonly procedencia: Procedencia
}

export const classeDe = (i: Investimento): ClasseProduto => i.classe

/** Produtos sem cobertura do FGC. O usuário precisa ser avisado. */
export const SEM_FGC: readonly ClasseProduto[] = ['CRI', 'CRA', 'DEBENTURE', 'FUNDO', 'TESOURO']

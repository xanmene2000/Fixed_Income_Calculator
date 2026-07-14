import type { Decimal } from '@core/decimal.js'
import type { PlainDate } from '@core/date/plain-date.js'

export type ClasseProduto =
  | 'CDB' | 'RDB' | 'LC'
  | 'LCI' | 'LCA'
  | 'POUPANCA'
  | 'TESOURO'
  | 'CRI' | 'CRA'
  | 'DEBENTURE'
  | 'FUNDO'

export type Titular = 'PF' | 'PJ'
export type PrazoFundo = 'CURTO' | 'LONGO'

/**
 * Janela de vigência de uma regra tributária.
 *
 * `fundamentoLegal` não é decoração: é o texto que a UI exibe ao lado do número.
 * Vivendo junto da regra, a citação nunca diverge da conta que foi aplicada.
 */
export interface Vigencia {
  readonly de: PlainDate
  readonly ate: PlainDate | null // null = ainda vigente
  readonly fundamentoLegal: string
  readonly nota?: string
}

/**
 * Faixa da tabela regressiva. `ateDiasCorridos: null` marca a última faixa (sem teto).
 * A contagem é sempre em dias CORRIDOS — o rendimento é que usa dias úteis.
 */
export interface FaixaIR {
  readonly ateDiasCorridos: number | null
  readonly aliquota: Decimal
}

export type RegraIR =
  | { readonly modo: 'ISENTO' }
  | { readonly modo: 'REGRESSIVA'; readonly faixas: readonly FaixaIR[] }
  | { readonly modo: 'FIXA'; readonly aliquota: Decimal }

export type RegraIOF =
  | { readonly modo: 'ISENTO' }
  /** tabela[d] = fração do rendimento retida no resgate com d dias corridos (d = 1..29). */
  | { readonly modo: 'TABELA_30D'; readonly tabela: Readonly<Record<number, Decimal>> }

export interface RegraComeCotas {
  readonly meses: readonly number[]
  readonly aliquotaCurto: Decimal
  readonly aliquotaLongo: Decimal
}

/**
 * O que o motor sabe sobre uma aplicação no momento em que precisa tributá-la.
 * `dataFatoGerador` é o resgate, o cupom ou o come-cotas — não a data da aplicação.
 */
export interface ContextoFiscal {
  readonly classe: ClasseProduto
  readonly titular: Titular
  readonly dataAplicacao: PlainDate
  readonly dataFatoGerador: PlainDate
  /** Debênture/CRI/CRA ao amparo da Lei 12.431/2011. Inverte a tributação. */
  readonly incentivado?: boolean
  readonly prazoFundo?: PrazoFundo
}

/**
 * Uma regra tributária é DADO, não código.
 *
 * Mudança de lei = nova entrada no registry com `vigencia.de` e o `ate` do set
 * anterior fechado. Nada de `if (ano >= 2026)` espalhado pelo motor.
 */
export interface RegraTributaria {
  readonly id: string
  readonly vigencia: Vigencia
  /**
   * Qual data escolhe a regra.
   *
   * 'FATO_GERADOR' é o padrão do IR de renda fixa no Brasil: vale a lei do dia do
   * resgate. 'APLICACAO' existe para leis com direito adquirido explícito, que
   * preservam o estoque anterior — exatamente o que a MP 1.303/2025 propunha e não
   * virou lei. É o que permite absorver uma mudança futura sem refatorar.
   */
  readonly ancoragem: 'FATO_GERADOR' | 'APLICACAO'
  readonly aplicaSe: (ctx: ContextoFiscal) => boolean
  readonly ir: RegraIR
  readonly iof: RegraIOF
  readonly comeCotas?: RegraComeCotas
  /** Desempate quando mais de uma regra casa. Maior vence. */
  readonly prioridade: number
}

/** Registro do que foi aplicado, para a UI exibir e o usuário auditar. */
export interface RegraAplicada {
  readonly id: string
  readonly fundamentoLegal: string
  readonly descricao: string
}

/**
 * View models: só strings prontas e números para ORDENAR.
 *
 * A UI nunca vê Decimal. Isso não é cerimônia: mantém a regra de arredondamento e a
 * formatação pt-BR num lugar só, e impede que um componente decida sozinho como
 * exibir dinheiro.
 */
export interface LinhaCusto {
  readonly rotulo: string
  readonly valor: string
  /** `true` quando o custo é zero. A UI mostra "—", provando que foi considerado. */
  readonly zerado: boolean
}

export interface EventoVM {
  readonly data: string
  readonly tipo: string
  readonly rotulo: string
  readonly valor: string
  readonly saldoApos: string
  readonly memoria: string
  readonly negativo: boolean
}

export interface RegraVM {
  readonly descricao: string
  readonly fundamentoLegal: string
}

export interface AvisoVM {
  readonly tipo: string
  readonly severidade: 'INFO' | 'ATENCAO'
  readonly mensagem: string
}

export interface ResultadoVM {
  readonly id: string
  readonly nome: string
  readonly classe: string
  readonly indexador: string

  readonly valorAplicado: string
  readonly valorBruto: string
  readonly valorLiquido: string
  readonly rendimentoLiquido: string

  readonly custos: readonly LinhaCusto[]
  readonly custoTotal: string

  readonly rentabilidadeLiquida: string
  readonly rentabilidadeLiquidaAA: string
  /**
   * Rótulo deliberado: "% do CDI acumulado no período", nunca "% do CDI".
   *
   * Um papel contratado a 95% do CDI aparece aqui como ~94,5% — está certo (a
   * capitalização é convexa), mas quem digitou 95 e lê 94,5 conclui que é bug.
   * O rótulo é o que evita a leitura errada.
   */
  readonly percentualCdiAcumulado?: string
  readonly aliquotaIR: string
  /**
   * A alíquota em FRAÇÃO, para a UI comparar numericamente (destacar a faixa na
   * tabela). Comparar as strings formatadas quebrava o destaque em silêncio.
   * `null` quando o produto é isento.
   */
  readonly aliquotaIRFracao: number | null
  /** Alíquota COM a razão embutida: "15,0% — prazo de 731 dias, acima de 720". */
  readonly aliquotaIRComRazao: string

  readonly prazo: string
  readonly eventos: readonly EventoVM[]
  readonly regras: readonly RegraVM[]
  readonly avisos: readonly AvisoVM[]

  /** Só para ordenar/comparar na UI. Nunca renderizado. */
  readonly ordenacao: { readonly rendimentoLiquido: number }
  readonly vencedor: boolean
  readonly diferencaParaVencedor?: string
}

export interface ComparacaoVM {
  readonly itens: readonly ResultadoVM[]
  readonly veredito: string
  /**
   * Quando true a UI NÃO destaca vencedor: a diferença é ruído, e coroar alguém
   * faz o usuário decidir pelo critério errado.
   */
  readonly empateTecnico: boolean
}

export type EstadoComparacao =
  | { readonly estado: 'incompleto'; readonly faltando: readonly string[] }
  | { readonly estado: 'erro'; readonly mensagem: string }
  | { readonly estado: 'ok'; readonly comparacao: ComparacaoVM }

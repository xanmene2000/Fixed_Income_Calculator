import type { Decimal } from '@core/decimal.js'
import type { PlainDate } from '@core/date/plain-date.js'

/**
 * De onde veio um número de mercado. Viaja junto do dado até a tela: o usuário
 * precisa saber se está olhando o CDI de hoje ou o do último deploy.
 */
export type Procedencia = 'BCB' | 'CACHE' | 'SNAPSHOT' | 'FALLBACK' | 'INFORMADO' | 'PROJETADO'

export interface Cotacao {
  readonly valor: Decimal
  readonly dataReferencia: PlainDate
  readonly procedencia: Procedencia
}

/**
 * Séries do BCB usadas pelo motor.
 *
 * Duas armadilhas aqui, ambas CONFIRMADAS contra a API e não supostas:
 *
 * 1. Cada taxa existe em duas séries — uma DIÁRIA e uma ANUALIZADA — e elas têm
 *    valores completamente diferentes para o mesmo dia:
 *
 *      série 12   = CDI diário        -> "0.052531"  (% ao dia)
 *      série 4389 = CDI anualizado    -> "14.15"     (% ao ano)
 *      série 11   = Selic over diária -> "0.052531"  (% ao dia)
 *      série 1178 = Selic over anual  -> "14.15"     (% ao ano)
 *
 *    Usamos SEMPRE as anualizadas: o motor trabalha em fração de taxa anual e aplica
 *    a fórmula CETIP para derivar a diária. Pegar a série diária e tratá-la como anual
 *    subestimaria o rendimento em ~270 vezes.
 *
 * 2. META Selic (432, decisão do Copom) ≠ Selic OVER (1178, taxa efetiva praticada).
 *    A poupança usa a META; a LFT usa a OVER. Trocar uma pela outra dá resultado
 *    plausível e errado. A série 432 inclusive traz datas FUTURAS, até o próximo Copom.
 */
export const SERIES_SGS = {
  CDI_AA: 4389, // CDI anualizado, base 252 — é o que a fórmula CETIP consome
  SELIC_OVER_AA: 1178, // Selic over ANUALIZADA (a 11 é a diária!)
  META_SELIC_AA: 432, // Meta Selic definida pelo Copom
  IPCA_MENSAL: 433, // variação mensal, em %
  TR_DIARIA: 226, // TR por data-base, com dataFim — ver trDoPeriodo()
} as const

/**
 * Dados de mercado, injetados no motor.
 *
 * É interface, não implementação: o motor nunca faz I/O. Quem busca no BCB é a
 * camada de aplicação; aqui os testes injetam fixtures e o resultado é determinístico.
 *
 * Todas as taxas são FRAÇÃO DECIMAL (0,1065 = 10,65% a.a.), nunca pontos percentuais.
 * Essa convenção vale em todo o motor e é travada por teste.
 */
export interface MarketData {
  /** CDI anualizado (fração) do dia. Dia não útil não tem CDI. */
  cdiEm(data: PlainDate): Cotacao
  /** Selic over anualizada (fração) do dia. */
  selicOverEm(data: PlainDate): Cotacao
  /** Meta Selic (fração) vigente na data. */
  metaSelicEm(data: PlainDate): Cotacao
  /** Variação do IPCA no mês da data (fração, ex.: 0,0045 = 0,45%). */
  ipcaDoMes(data: PlainDate): Cotacao
  /**
   * TR do período de um mês que COMEÇA em `inicioDoPeriodo` (fração).
   *
   * A TR não é "do mês": a série 226 publica um valor por data-base, válido de `data`
   * até `dataFim` (exatamente um mês depois). Confirmado na API:
   *
   *   { "data": "12/07/2026", "dataFim": "12/08/2026", "valor": "0.1713" }
   *
   * Logo, a poupança de um depósito em 12/07 usa a TR com data-base 12/07 para o
   * aniversário de 12/08 — e não a "TR de agosto". Tratá-la como mensal escolheria
   * o valor errado para todo depósito que não cai no dia 1º.
   */
  trDoPeriodo(inicioDoPeriodo: PlainDate): Cotacao
}

export class DadoDeMercadoIndisponivelError extends Error {
  constructor(serie: string, data: string) {
    super(`Sem dado de ${serie} para ${data} e sem projeção configurada.`)
    this.name = 'DadoDeMercadoIndisponivelError'
  }
}

import { D } from '@core/decimal.js'
import { FAIXAS_REGRESSIVAS } from '@tax/rules/ir-regressivo.js'

export type { Investimento, ResultadoSimulacao, EventoFluxo, Aviso } from '@products/types.js'
export type { Comparacao, ItemComparado } from '@compare/comparador.js'
export type { Indexador } from '@indexers/types.js'
export type { ClasseProduto, RegraAplicada } from '@tax/types.js'
export type { Procedencia } from '@market/types.js'

/**
 * Contrato entre o motor e o app, verificado em tempo de execução no boot.
 *
 * Duas ambiguidades aqui geram erro de 100× e passam despercebidas em code review:
 *  - taxa é fração (0,1065) ou pontos percentuais (10,65)?
 *  - percentual do CDI é 1,10 ou 110?
 *
 * A convenção é FRAÇÃO em todo o motor, e a multiplicação por 100 acontece só em
 * `format/`. Isto aqui não é teste unitário: roda no boot do app e falha alto se o
 * motor mudar de convenção sem o app saber — um número 100× errado numa calculadora
 * de dinheiro não pode depender de alguém rodar a suíte.
 */
export function verificarContrato(): void {
  const erros: string[] = []

  // A tabela de IR tem que estar em fração: 0,225 e não 22,5.
  const maior = FAIXAS_REGRESSIVAS[0]!.aliquota
  if (!maior.equals(D('0.225'))) {
    erros.push(`Alíquota máxima de IR deveria ser 0.225 (fração), veio ${maior.toString()}`)
  }
  if (maior.gt(D(1))) {
    erros.push('O motor está devolvendo taxa em pontos percentuais, não em fração.')
  }

  // E a tabela tem que continuar sendo regressiva de 4 faixas (trava anti-MP1303).
  if (FAIXAS_REGRESSIVAS.length !== 4) {
    erros.push(`Esperadas 4 faixas de IR, encontradas ${FAIXAS_REGRESSIVAS.length}`)
  }

  if (erros.length > 0) {
    throw new Error(`Contrato motor↔app violado:\n${erros.map((e) => `  - ${e}`).join('\n')}`)
  }
}

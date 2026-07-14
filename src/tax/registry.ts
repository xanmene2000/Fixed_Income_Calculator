import { COME_COTAS_RF } from './rules/come-cotas.js'
import {
  ISENCAO_PF_11033,
  ISENCAO_PF_DEBENTURE_INCENTIVADA,
  ISENCAO_POUPANCA_PF,
} from './rules/ir-isento.js'
import { IR_REGRESSIVO_RF } from './rules/ir-regressivo.js'
import type { RegraTributaria } from './types.js'

/** Fundos herdam o IR regressivo e ainda antecipam via come-cotas. */
export const IR_FUNDO_RF: RegraTributaria = {
  ...IR_REGRESSIVO_RF,
  id: 'IR_FUNDO_RF_COME_COTAS',
  vigencia: {
    de: IR_REGRESSIVO_RF.vigencia.de,
    ate: null,
    fundamentoLegal: 'Lei 11.033/2004, art. 1º; IN RFB 1.585/2015, art. 9º',
  },
  aplicaSe: (c) => c.classe === 'FUNDO',
  comeCotas: COME_COTAS_RF,
  prioridade: 15, // acima do regressivo genérico, que também casaria com FUNDO
}

/**
 * O conjunto de regras vigentes.
 *
 * Para absorver uma mudança de lei: feche a `vigencia.ate` da regra atual e
 * acrescente a nova aqui. Nenhum outro arquivo do motor precisa mudar.
 */
export const REGISTRY: readonly RegraTributaria[] = Object.freeze([
  IR_REGRESSIVO_RF,
  IR_FUNDO_RF,
  ISENCAO_PF_11033,
  ISENCAO_PF_DEBENTURE_INCENTIVADA,
  ISENCAO_POUPANCA_PF,
])

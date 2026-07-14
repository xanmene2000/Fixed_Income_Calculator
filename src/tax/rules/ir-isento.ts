import { pd } from '@core/date/plain-date.js'
import type { RegraTributaria } from '../types.js'

/**
 * Isenção de IR para pessoa física — Lei 11.033/2004, art. 3º.
 *
 * Situação verificada em 2026: LCI, LCA, CRI e CRA seguem 100% isentas para PF.
 * A MP 1.303/2025 propunha tributá-las em 5% a partir de 2026, mas caducou em
 * outubro de 2025 sem conversão em lei — a isenção permanece integral.
 *
 * Sem IOF por construção: estes papéis têm prazo mínimo de carência legal bem
 * acima dos 30 dias em que o IOF incide.
 */
export const ISENCAO_PF_11033: RegraTributaria = {
  id: 'ISENCAO_PF_LEI_11033_ART3',
  vigencia: {
    de: pd(2004, 12, 22),
    ate: null,
    fundamentoLegal: 'Lei 11.033/2004, art. 3º',
    nota:
      'Isenção mantida integralmente em 2026: a MP 1.303/2025, que propunha 5% de ' +
      'IR sobre estes papéis, caducou em outubro de 2025 sem conversão em lei.',
  },
  ancoragem: 'FATO_GERADOR',
  aplicaSe: (c) =>
    c.titular === 'PF' && (c.classe === 'LCI' || c.classe === 'LCA' || c.classe === 'CRI' || c.classe === 'CRA'),
  ir: { modo: 'ISENTO' },
  iof: { modo: 'ISENTO' },
  prioridade: 20,
}

/**
 * Debêntures incentivadas de infraestrutura — Lei 12.431/2011, art. 2º.
 *
 * Regra separada da anterior porque o fundamento legal é outro: a UI cita a lei
 * que de fato embasou o cálculo, e uma eventual mudança atinge só uma delas.
 */
export const ISENCAO_PF_DEBENTURE_INCENTIVADA: RegraTributaria = {
  id: 'ISENCAO_PF_LEI_12431',
  vigencia: {
    de: pd(2011, 6, 24),
    ate: null,
    fundamentoLegal: 'Lei 12.431/2011, art. 2º',
    nota: 'Alíquota zero de IR para PF em debêntures incentivadas de infraestrutura.',
  },
  ancoragem: 'FATO_GERADOR',
  aplicaSe: (c) => c.titular === 'PF' && c.classe === 'DEBENTURE' && c.incentivado === true,
  ir: { modo: 'ISENTO' },
  iof: { modo: 'ISENTO' },
  prioridade: 20,
}

/**
 * Poupança de pessoa física — Lei 8.981/1995, art. 68, II.
 * Isenta de IR e fora do campo do IOF.
 */
export const ISENCAO_POUPANCA_PF: RegraTributaria = {
  id: 'ISENCAO_POUPANCA_PF',
  vigencia: {
    de: pd(1995, 1, 20),
    ate: null,
    fundamentoLegal: 'Lei 8.981/1995, art. 68, II',
  },
  ancoragem: 'FATO_GERADOR',
  aplicaSe: (c) => c.titular === 'PF' && c.classe === 'POUPANCA',
  ir: { modo: 'ISENTO' },
  iof: { modo: 'ISENTO' },
  prioridade: 20,
}

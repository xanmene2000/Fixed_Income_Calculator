import { D } from '@core/decimal.js'
import { pd } from '@core/date/plain-date.js'
import type { FaixaIR, RegraTributaria } from '../types.js'
import { TABELA_IOF_30D } from './iof-30-dias.js'

/**
 * Tabela regressiva do IR de renda fixa — Lei 11.033/2004, art. 1º.
 *
 * ATENÇÃO ao ler notícia sobre isto: a MP 1.303/2025 propôs substituir esta tabela
 * por uma alíquota única de 17,5% a partir de 2026, mas CADUCOU em outubro de 2025
 * sem ser convertida em lei. Muito conteúdo publicado descreve a regra que nunca
 * entrou em vigor. A tabela abaixo continua valendo. Ver tests/unit/tributacao.test.ts,
 * que trava este comportamento contra "correções" bem-intencionadas.
 */
export const FAIXAS_REGRESSIVAS: readonly FaixaIR[] = Object.freeze([
  { ateDiasCorridos: 180, aliquota: D('0.225') },
  { ateDiasCorridos: 360, aliquota: D('0.20') },
  { ateDiasCorridos: 720, aliquota: D('0.175') },
  { ateDiasCorridos: null, aliquota: D('0.15') },
])

export const IR_REGRESSIVO_RF: RegraTributaria = {
  id: 'IR_REGRESSIVO_RF_2005',
  vigencia: {
    de: pd(2005, 1, 1),
    ate: null,
    fundamentoLegal: 'Lei 11.033/2004, art. 1º',
    nota:
      'Tabela regressiva vigente. A MP 1.303/2025, que propunha alíquota única de ' +
      '17,5%, caducou em outubro de 2025 sem conversão em lei.',
  },
  ancoragem: 'FATO_GERADOR',
  aplicaSe: (c) =>
    c.classe === 'CDB' || c.classe === 'RDB' || c.classe === 'LC' ||
    c.classe === 'TESOURO' || c.classe === 'FUNDO' ||
    ((c.classe === 'DEBENTURE' || c.classe === 'CRI' || c.classe === 'CRA') && !c.incentivado),
  ir: { modo: 'REGRESSIVA', faixas: FAIXAS_REGRESSIVAS },
  iof: { modo: 'TABELA_30D', tabela: TABELA_IOF_30D },
  prioridade: 10,
}

/** Descreve a faixa aplicada em linguagem de gente — a UI exibe isto junto do valor. */
export function descreverFaixa(diasCorridos: number): string {
  if (diasCorridos <= 180) return `prazo de ${diasCorridos} dias, até 180`
  if (diasCorridos <= 360) return `prazo de ${diasCorridos} dias, entre 181 e 360`
  if (diasCorridos <= 720) return `prazo de ${diasCorridos} dias, entre 361 e 720`
  return `prazo de ${diasCorridos} dias, acima de 720`
}

import { D } from '@core/decimal.js'
import type { RegraComeCotas } from '../types.js'

/**
 * Come-cotas de fundos de renda fixa — IN RFB 1.585/2015, art. 9º.
 *
 * Fato gerador: último dia útil de maio e de novembro. A alíquota é a MÍNIMA da
 * tabela regressiva conforme o prazo da carteira (15% longo / 20% curto); o
 * complemento até a faixa devida é acertado no resgate.
 *
 * A cobrança é em COTAS, não em dinheiro: o valor da cota não muda, a quantidade cai.
 */
export const COME_COTAS_RF: RegraComeCotas = Object.freeze({
  meses: Object.freeze([5, 11]),
  aliquotaCurto: D('0.20'),
  aliquotaLongo: D('0.15'),
})

/**
 * ARQUIVO GERADO — não edite à mão.
 * Produzido por scripts/snapshot-mercado.ts em 2026-07-14.
 *
 * É o último recurso do app quando o BCB não responde e não há cache. Os valores
 * estão em FRAÇÃO (0.1415 = 14,15% a.a.), como o resto do motor.
 */
import { D } from '@core/decimal.js'

export const SNAPSHOT_GERADO_EM = '2026-07-14'

export const SNAPSHOT_MERCADO = {
  cdi: { valor: D('0.1415'), dataReferencia: '2026-07-13' },
  selicOver: { valor: D('0.1415'), dataReferencia: '2026-07-14' },
  metaSelic: { valor: D('0.1425'), dataReferencia: '2026-08-05' },
  ipcaMensal: { valor: D('0.0016'), dataReferencia: '2026-06-01' },
  tr: { valor: D('0.001731'), dataReferencia: '2026-07-13' },
} as const

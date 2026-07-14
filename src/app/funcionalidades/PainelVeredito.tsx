import type { ComparacaoVM } from '../engine/viewmodels.js'

/**
 * O momento em que o app entrega valor.
 *
 * Vem ANTES da tabela de propósito: o usuário não quer uma tabela, quer saber qual é
 * melhor e por quê. `aria-live="polite"` porque o resultado muda enquanto se digita —
 * sem isso, quem usa leitor de tela nunca fica sabendo que a resposta chegou. `polite`
 * e não `assertive` para não picotar a leitura a cada tecla.
 */
export function PainelVeredito({ c }: { c: ComparacaoVM }) {
  const vencedor = c.itens[0]
  if (!vencedor) return null

  return (
    <section
      aria-live="polite"
      aria-atomic="true"
      className={`rounded-2xl border-2 p-5 sm:p-6 ${
        c.empateTecnico ? 'border-slate-300 bg-white' : 'border-emerald-300 bg-emerald-50'
      }`}
    >
      <p className="text-lg font-semibold leading-snug text-slate-900 sm:text-xl">{c.veredito}</p>

      {!c.empateTecnico && (
        <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <div>
            <span className="block text-xs uppercase tracking-wide text-slate-600">Líquido no vencimento</span>
            <span className="text-2xl font-bold tabular-nums text-slate-900">{vencedor.valorLiquido}</span>
          </div>
          <div>
            <span className="block text-xs uppercase tracking-wide text-slate-600">Rendimento</span>
            <span className="text-xl font-semibold tabular-nums text-emerald-800">
              {vencedor.rendimentoLiquido}
            </span>
          </div>
          {vencedor.percentualCdiAcumulado && (
            <div>
              <span className="block text-xs uppercase tracking-wide text-slate-600">
                Do CDI acumulado no período
              </span>
              <span className="text-xl font-semibold tabular-nums text-slate-900">
                {vencedor.percentualCdiAcumulado}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

import { CampoSelecao, CampoTaxa, Selo } from '../componentes/Campos.js'
import { REGISTRY, ROTULO_INDEXADOR, SUFIXO_TAXA, TIPOS_PRODUTO } from '../produtos/registry.js'
import { nomeAutomatico } from '../produtos/nome.js'
import { useStore, type DraftInvestimento, type TipoIndexador, type TipoProduto } from '../estado/store.js'
import type { ResultadoVM } from '../engine/viewmodels.js'

/**
 * Cartão de ENTRADA.
 *
 * Cartões agrupam contexto e são ótimos para preencher; a comparação em si acontece na
 * tabela. Usar cada um no que serve.
 *
 * Os campos são condicionais pelo registry — nenhum `if (tipo === 'LCI')` aqui.
 */
export function CartaoInvestimento({
  draft,
  resultado,
  podeRemover,
}: {
  draft: DraftInvestimento
  resultado?: ResultadoVM
  podeRemover: boolean
}) {
  const alterar = useStore((s) => s.alterar)
  const duplicar = useStore((s) => s.duplicar)
  const remover = useStore((s) => s.remover)
  const def = REGISTRY[draft.tipo]

  return (
    <article
      className={`flex min-w-[280px] flex-1 snap-start flex-col gap-4 rounded-2xl border bg-white p-4 shadow-sm ${
        resultado?.vencedor ? 'border-emerald-400 ring-2 ring-emerald-200' : 'border-slate-200'
      }`}
    >
      <header className="flex items-start justify-between gap-2">
        <input
          className="w-full rounded border-0 bg-transparent p-0 text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:ring-0"
          value={draft.apelido}
          placeholder={nomeAutomatico(draft)}
          aria-label="Apelido do investimento"
          onChange={(e) => alterar(draft.id, { apelido: e.target.value })}
        />
        {resultado?.vencedor && (
          // Nunca só por cor: selo textual + ícone. Daltonismo afeta ~8% dos homens.
          <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
            ★ Melhor
          </span>
        )}
      </header>

      <CampoSelecao<TipoProduto>
        rotulo="Produto"
        valor={draft.tipo}
        opcoes={TIPOS_PRODUTO.map((t) => ({ valor: t, rotulo: REGISTRY[t].rotulo }))}
        onChange={(t) => alterar(draft.id, { tipo: t, indexador: REGISTRY[t].indexadores[0] ?? 'PERCENTUAL_CDI' })}
        dica={def.descricaoCurta}
      />

      {/* Poupança renderiza ZERO campos de taxa. Não é omissão: ela não tem taxa a
          contratar, e mostrar um campo vazio faria o usuário achar que precisa preencher. */}
      {def.indexadores.length > 0 && (
        <>
          {def.indexadores.length > 1 && (
            <CampoSelecao<TipoIndexador>
              rotulo="Remuneração"
              valor={draft.indexador}
              opcoes={def.indexadores.map((i) => ({ valor: i, rotulo: ROTULO_INDEXADOR[i] }))}
              onChange={(i) => alterar(draft.id, { indexador: i })}
            />
          )}
          <CampoTaxa
            rotulo={draft.indexador === 'IPCA_MAIS' ? 'IPCA mais' : 'Taxa'}
            valor={draft.taxa}
            sufixo={SUFIXO_TAXA[draft.indexador]}
            onChange={(v) => alterar(draft.id, { taxa: v })}
          />
        </>
      )}

      {def.temTaxaAdm && (
        <>
          <CampoTaxa
            rotulo="Taxa de administração"
            valor={draft.taxaAdm}
            sufixo="% a.a."
            onChange={(v) => alterar(draft.id, { taxaAdm: v })}
            dica="Já embutida no valor da cota. É o que faz a cota render menos."
          />
          <CampoSelecao<'CURTO' | 'LONGO'>
            rotulo="Prazo da carteira"
            valor={draft.prazoFundo}
            opcoes={[
              { valor: 'LONGO', rotulo: 'Longo prazo (come-cotas 15%)' },
              { valor: 'CURTO', rotulo: 'Curto prazo (come-cotas 20%)' },
            ]}
            onChange={(v) => alterar(draft.id, { prazoFundo: v })}
          />
        </>
      )}

      {def.temToggleIncentivada && (
        // Toggle, não tipo separado: inverte a tributação inteira.
        <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-slate-400"
            checked={draft.incentivada}
            onChange={(e) => alterar(draft.id, { incentivada: e.target.checked })}
          />
          <span>
            <span className="font-medium text-slate-900">Debênture incentivada</span>
            <span className="block text-xs text-slate-600">
              De infraestrutura, ao amparo da Lei 12.431. Isenta de IR para pessoa física.
            </span>
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-1.5">
        {def.selos.map((s) => (
          <Selo key={s.texto} tom={s.tom}>{s.texto}</Selo>
        ))}
      </div>

      {resultado && (
        <div className="mt-auto border-t border-slate-100 pt-3">
          <span className="block text-xs uppercase tracking-wide text-slate-500">Líquido</span>
          <span className="text-xl font-bold tabular-nums text-slate-900">{resultado.valorLiquido}</span>
          <span className="ml-2 text-sm tabular-nums text-slate-600">
            ({resultado.rentabilidadeLiquidaAA} a.a.)
          </span>
        </div>
      )}

      <footer className="flex gap-3 text-sm">
        <button
          type="button"
          className="text-blue-700 underline underline-offset-2 hover:text-blue-900"
          onClick={() => duplicar(draft.id)}
        >
          Duplicar
        </button>
        {podeRemover && (
          <button
            type="button"
            className="text-slate-500 underline underline-offset-2 hover:text-slate-800"
            onClick={() => remover(draft.id)}
          >
            Remover
          </button>
        )}
      </footer>
    </article>
  )
}

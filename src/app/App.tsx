import { CampoData, CampoMoeda, CampoTaxa } from './componentes/Campos.js'
import { useComparacao } from './engine/useComparacao.js'
import { useMarketData } from './mercado/useMarketData.js'
import { MAX_INVESTIMENTOS, useStore } from './estado/store.js'
import { CartaoInvestimento } from './funcionalidades/CartaoInvestimento.js'
import { PainelVeredito } from './funcionalidades/PainelVeredito.js'
import { TabelaComparativa } from './funcionalidades/TabelaComparativa.js'
import { Confianca } from './funcionalidades/Confianca.js'
import { formatDataISO } from './format/index.js'

export default function App() {
  const drafts = useStore((s) => s.drafts)
  const adicionar = useStore((s) => s.adicionar)
  const estado = useComparacao()
  const mercado = useMarketData()

  const porId = estado.estado === 'ok' ? new Map(estado.comparacao.itens.map((i) => [i.id, i])) : new Map()

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <a href="#resultado" className="sr-only focus:not-sr-only">Pular para o resultado</a>

      <header className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Calculadora de renda fixa</h1>
        <p className="mt-1 text-slate-600">
          Compare investimentos pelo que importa: o que sobra no seu bolso depois do imposto.
        </p>
      </header>

      <BarraIndicadores mercado={mercado} />

      <section className="mb-6 grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <CampoMoeda rotulo="Valor a aplicar" valor={useStore((s) => s.valorAplicado)} onChange={useStore((s) => s.setValor)} />
        <CampoData rotulo="Data de início" valor={useStore((s) => s.dataInicio)} onChange={useStore((s) => s.setDataInicio)} />
        <CampoTaxa rotulo="Prazo" valor={useStore((s) => s.prazoMeses)} sufixo="meses" onChange={useStore((s) => s.setPrazoMeses)} />
      </section>

      <div id="resultado" className="mb-6">
        {estado.estado === 'ok' && <PainelVeredito c={estado.comparacao} />}
        {estado.estado === 'incompleto' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-600" aria-live="polite">
            {estado.faltando.map((f, i) => <p key={i}>{f}</p>)}
          </div>
        )}
        {estado.estado === 'erro' && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-800" role="alert">
            {estado.mensagem}
          </div>
        )}
      </div>

      {/* Mobile: scroll-x com snap — o paradigma nativo de comparação no celular.
          Desktop: grid. */}
      <div className="mb-6 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-2 md:overflow-visible lg:grid-cols-4">
        {drafts.map((d) => (
          <CartaoInvestimento
            key={d.id}
            draft={d}
            resultado={porId.get(d.id)}
            podeRemover={drafts.length > 1}
          />
        ))}
      </div>

      {drafts.length < MAX_INVESTIMENTOS && (
        <button
          type="button"
          onClick={adicionar}
          className="mb-8 w-full rounded-xl border-2 border-dashed border-slate-300 py-3 text-sm font-medium text-slate-600 hover:border-blue-400 hover:text-blue-700"
        >
          + Adicionar investimento
        </button>
      )}

      {estado.estado === 'ok' && (
        <>
          <section className="mb-8">
            <h2 className="mb-3 text-lg font-semibold text-slate-900">Comparação detalhada</h2>
            <TabelaComparativa c={estado.comparacao} />
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Auditoria</h2>
            {estado.comparacao.itens.map((i) => (
              <Confianca key={i.id} r={i} />
            ))}
          </section>
        </>
      )}

      <footer className="mt-10 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-500">
        <p>
          Cálculos em base 252 dias úteis com calendário de feriados ANBIMA. Fator DI pela
          metodologia CETIP/B3. Simulações pós-fixadas assumem a taxa atual constante até o
          resgate — o rendimento real de um papel pós-fixado só é conhecido no vencimento.
        </p>
      </footer>
    </div>
  )
}

/**
 * Selo de procedência em toda taxa de mercado.
 *
 * O enquadramento importa quando o dado está velho: a conta não está errada, a
 * premissa é que envelheceu. Dizer "erro" aqui destruiria confiança sem motivo.
 */
function BarraIndicadores({ mercado }: { mercado: ReturnType<typeof useMarketData> }) {
  const { cdi, metaSelic, ipca } = mercado.indicadores
  const rotulo = (fonte: string) => (fonte === 'BCB' ? 'Banco Central' : fonte === 'CACHE' ? 'em cache' : 'último dado disponível')

  return (
    <div className="mb-6">
      <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
        {[
          { nome: 'CDI', d: cdi, sufixo: 'a.a.' },
          { nome: 'Meta Selic', d: metaSelic, sufixo: 'a.a.' },
          { nome: 'IPCA', d: ipca, sufixo: 'no mês' },
        ].map(({ nome, d, sufixo }) => (
          <span key={nome} className="inline-flex items-baseline gap-1.5">
            <span className="text-slate-600">{nome}</span>
            <strong className="tabular-nums text-slate-900">{d.valor}</strong>
            <span className="text-slate-500">{sufixo}</span>
            <span className={`text-xs ${d.fonte === 'SNAPSHOT' ? 'text-amber-700' : 'text-slate-400'}`}>
              · {rotulo(d.fonte)}, {formatDataISO(d.dataReferencia)}
            </span>
          </span>
        ))}
      </div>

      {mercado.offline && (
        <p className="mt-2 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
          Não conseguimos falar com o Banco Central agora. Usando os últimos dados disponíveis —
          os valores continuam corretos para essas taxas.{' '}
          <button type="button" onClick={mercado.recarregar} className="underline underline-offset-2">
            Tentar de novo
          </button>
        </p>
      )}
    </div>
  )
}

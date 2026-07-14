import { useState } from 'react'
import { FAIXAS_REGRESSIVAS } from '@tax/rules/ir-regressivo.js'
import { formatPercent } from '../format/index.js'
import type { ResultadoVM } from '../engine/viewmodels.js'

/**
 * Camada de confiança: rastreabilidade revelada progressivamente.
 *
 * Ninguém confia num número que aparece do nada. Resposta primeiro, prova a um clique.
 * Usa `<details>` nativo: acessível de fábrica, sobrevive sem JS, e dá Ctrl+F do
 * browser dentro da memória de cálculo — que é exatamente o que um auditor faz.
 */
export function Confianca({ r }: { r: ResultadoVM }) {
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white">
      <summary className="cursor-pointer list-none p-4 font-medium text-slate-800 marker:content-none">
        <span className="inline-block transition-transform group-open:rotate-90">▸</span>{' '}
        Como chegamos nesse número — {r.nome}
      </summary>

      <div className="space-y-6 border-t border-slate-100 p-4">
        {r.avisos.length > 0 && (
          <ul className="space-y-2">
            {r.avisos.map((a, i) => (
              <li
                key={i}
                className={`rounded-lg p-3 text-sm ${
                  a.severidade === 'ATENCAO'
                    ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                    : 'bg-blue-50 text-blue-900 ring-1 ring-blue-200'
                }`}
              >
                {a.mensagem}
              </li>
            ))}
          </ul>
        )}

        <MemoriaCalculo r={r} />
        <TabelaRegressivaIR aliquotaAplicada={r.aliquotaIRFracao} />
        <RegrasAplicadas r={r} />
      </div>
    </details>
  )
}

/**
 * O ledger auditável.
 *
 * Colapsado em marcos por padrão: 500 dias úteis não podem virar 500 linhas na tela.
 */
function MemoriaCalculo({ r }: { r: ResultadoVM }) {
  const [tudo, setTudo] = useState(false)
  const marcos = r.eventos.filter((e) => e.tipo !== 'RENDIMENTO' || r.eventos.length < 12)
  const visiveis = tudo ? r.eventos : marcos

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">Memória de cálculo</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th scope="col" className="p-2 text-left font-medium">Data</th>
              <th scope="col" className="p-2 text-left font-medium">Evento</th>
              <th scope="col" className="p-2 text-left font-medium">Fórmula</th>
              <th scope="col" className="p-2 text-right font-medium">Valor</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {visiveis.map((e, i) => (
              <tr key={i} className="border-b border-slate-50 align-top">
                <td className="whitespace-nowrap p-2 text-slate-600">{e.data}</td>
                <td className="whitespace-nowrap p-2 font-medium text-slate-800">{e.rotulo}</td>
                <td className="p-2 font-mono text-[11px] leading-relaxed text-slate-500">{e.memoria}</td>
                <td className={`whitespace-nowrap p-2 text-right font-medium ${e.negativo ? 'text-red-700' : 'text-slate-900'}`}>
                  {e.valor}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.eventos.length > marcos.length && (
        <button
          type="button"
          className="mt-2 text-xs text-blue-700 underline underline-offset-2"
          onClick={() => setTudo((t) => !t)}
        >
          {tudo ? 'Mostrar só os marcos' : `Ver todos os ${r.eventos.length} eventos`}
        </button>
      )}
    </section>
  )
}

/**
 * A tabela regressiva com a faixa aplicada destacada.
 *
 * Ver a própria posição na tabela convence muito mais que ler "15%" — é o motivo de
 * ela existir. As faixas vêm do motor (`FAIXAS_REGRESSIVAS`), não de uma cópia na UI:
 * uma UI que chumba a tabela vai, um dia, exibir a alíquota errada para a conta certa.
 *
 * A comparação é NUMÉRICA (fração), nunca por texto formatado. Comparar strings
 * quebrava o destaque em silêncio: "15,0%" da UI nunca batia com o "15%" gerado aqui,
 * e a linha certa simplesmente nunca acendia.
 */
function TabelaRegressivaIR({ aliquotaAplicada }: { aliquotaAplicada: number | null }) {
  const linhas = FAIXAS_REGRESSIVAS.map((f, i) => {
    const de = i === 0 ? 0 : (FAIXAS_REGRESSIVAS[i - 1]!.ateDiasCorridos ?? 0) + 1
    const ate = f.ateDiasCorridos
    return {
      faixa: ate === null ? `Acima de ${de - 1} dias` : `De ${de} a ${ate} dias`,
      aliquota: formatPercent(f.aliquota, 1),
      fracao: f.aliquota.toNumber(),
    }
  })

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">Tabela regressiva do IR</h3>
      <table className="w-full border-collapse text-xs">
        <caption className="sr-only">
          Faixas de Imposto de Renda por prazo, com a faixa aplicada destacada
        </caption>
        <tbody>
          {linhas.map((l) => {
            const aplicada = aliquotaAplicada !== null && Math.abs(l.fracao - aliquotaAplicada) < 1e-9
            return (
              <tr key={l.faixa} className={aplicada ? 'bg-blue-50 font-semibold text-blue-900' : 'text-slate-600'}>
                <td className="p-2">
                  {aplicada && <span aria-hidden="true">▶ </span>}
                  {l.faixa}
                </td>
                <td className="p-2 text-right tabular-nums">{l.aliquota}</td>
                <td className="p-2 text-xs">{aplicada ? '← a sua' : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">
        {aliquotaAplicada === null
          ? 'Este produto é isento: a tabela não se aplica.'
          : 'Prazo em dias corridos. Base legal: Lei 11.033/2004, art. 1º.'}
      </p>
    </section>
  )
}

/** Fundamento legal vindo do MOTOR — nunca de uma string chumbada aqui. */
function RegrasAplicadas({ r }: { r: ResultadoVM }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">Regras aplicadas</h3>
      <ul className="space-y-1.5 text-xs">
        {r.regras.map((x, i) => (
          <li key={i} className="flex flex-wrap gap-x-2 text-slate-700">
            <span className="font-medium">{x.descricao}</span>
            <span className="text-slate-500">— {x.fundamentoLegal}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

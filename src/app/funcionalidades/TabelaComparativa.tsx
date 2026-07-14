import type { ComparacaoVM } from '../engine/viewmodels.js'

/**
 * Tabela de SAÍDA.
 *
 * `<table>` real com primeira coluna sticky e scroll-x. NÃO vira cards no mobile:
 * transformar em cards destrói o alinhamento das métricas, que é justamente o que
 * torna a comparação possível.
 *
 * Os custos aparecem com sinal negativo explícito e a soma fecha na tela, porque o
 * usuário audita a conta com os olhos. Custo zero vira "—": provar que o IOF foi
 * considerado e deu zero é informação; esconder faz parecer esquecimento.
 */
export function TabelaComparativa({ c }: { c: ComparacaoVM }) {
  const linhasCusto = c.itens[0]?.custos ?? []

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
      <table className="w-full min-w-[500px] border-collapse text-sm">
        <caption className="sr-only">
          Comparação de rendimento líquido entre os investimentos simulados
        </caption>
        <thead>
          <tr className="border-b border-slate-200">
            <th scope="col" className="sticky left-0 z-10 bg-white p-3 text-left font-medium text-slate-600">
              Métrica
            </th>
            {c.itens.map((i) => (
              <th key={i.id} scope="col" className="min-w-[140px] p-3 text-right font-semibold text-slate-900">
                {i.nome}
                {i.vencedor && <span className="ml-1 text-emerald-700" aria-label="melhor resultado">★</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          <Linha rotulo="Valor bruto" c={c} valor={(i) => i.valorBruto} />

          {linhasCusto.map((_, idx) => (
            <Linha
              key={idx}
              rotulo={`(−) ${linhasCusto[idx]!.rotulo}`}
              c={c}
              valor={(i) => i.custos[idx]?.valor ?? '—'}
              suave
            />
          ))}

          <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
            <th scope="row" className="sticky left-0 z-10 bg-slate-50 p-3 text-left">
              = Valor líquido
            </th>
            {c.itens.map((i) => (
              <td key={i.id} className={`p-3 text-right ${i.vencedor ? 'text-emerald-800' : 'text-slate-900'}`}>
                {i.valorLiquido}
              </td>
            ))}
          </tr>

          <Linha rotulo="Rendimento líquido" c={c} valor={(i) => i.rendimentoLiquido} />
          <Linha rotulo="Rentabilidade líquida a.a." c={c} valor={(i) => i.rentabilidadeLiquidaAA} />
          <Linha
            // Rótulo deliberado: "do CDI acumulado no período", nunca "do CDI".
            // Um papel de 95% do CDI aparece como ~94,5% — está certo (a capitalização
            // é convexa), e o rótulo é o que impede o usuário achar que é bug.
            rotulo="% do CDI acumulado no período"
            c={c}
            valor={(i) => i.percentualCdiAcumulado ?? '—'}
          />
          <Linha rotulo="Alíquota de IR" c={c} valor={(i) => i.aliquotaIR} />
          <Linha rotulo="Prazo" c={c} valor={(i) => i.prazo} />
        </tbody>
      </table>
    </div>
  )
}

function Linha({
  rotulo,
  c,
  valor,
  suave,
}: {
  rotulo: string
  c: ComparacaoVM
  valor: (i: ComparacaoVM['itens'][number]) => string
  suave?: boolean
}) {
  return (
    <tr className="border-b border-slate-100">
      <th
        scope="row"
        className={`sticky left-0 z-10 bg-white p-3 text-left font-normal ${suave ? 'text-slate-500' : 'text-slate-700'}`}
      >
        {rotulo}
      </th>
      {c.itens.map((i) => {
        const v = valor(i)
        return (
          <td key={i.id} className={`p-3 text-right ${v === '—' ? 'text-slate-400' : suave ? 'text-slate-600' : 'text-slate-900'}`}>
            {v}
          </td>
        )
      })}
    </tr>
  )
}

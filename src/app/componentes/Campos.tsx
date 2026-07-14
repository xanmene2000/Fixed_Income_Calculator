import { useId, type ReactNode } from 'react'
import { parseMoedaCentavos } from '../format/index.js'

interface CampoBase {
  readonly rotulo: string
  readonly dica?: string
  readonly erro?: string
}

/**
 * Campo monetário no padrão centavos-da-direita.
 *
 * O usuário digita só dígitos e o valor se monta da direita: "12345" vira R$ 123,45.
 * É o padrão dos apps de banco e o único que nunca briga com o cursor — não existe
 * posição inválida porque o usuário jamais digita separador.
 */
export function CampoMoeda({
  rotulo, dica, valor, onChange,
}: CampoBase & { valor: string; onChange: (v: string) => void }) {
  const id = useId()
  const formatado = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(parseMoedaCentavos(valor).toNumber())

  return (
    <div>
      <label className="rotulo" htmlFor={id}>{rotulo}</label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
          R$
        </span>
        <input
          id={id}
          className="campo pl-9 text-right tabular-nums"
          inputMode="decimal"
          value={formatado}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={dica ? `${id}-dica` : undefined}
        />
      </div>
      {dica && <p className="dica" id={`${id}-dica`}>{dica}</p>}
    </div>
  )
}

/**
 * Campo de taxa, deliberadamente tolerante.
 *
 * Aceita "110", "110,5", "110.5" e "110,5%" — a pessoa cola de todo lugar. A unidade
 * é adorno VISUAL, nunca texto digitável.
 */
export function CampoTaxa({
  rotulo, dica, erro, valor, sufixo, onChange,
}: CampoBase & { valor: string; sufixo: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div>
      <label className="rotulo" htmlFor={id}>{rotulo}</label>
      <div className="relative">
        <input
          id={id}
          className={`campo pr-24 text-right tabular-nums ${erro ? 'border-red-500' : ''}`}
          inputMode="decimal"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : dica ? `${id}-dica` : undefined}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">
          {sufixo}
        </span>
      </div>
      {erro ? (
        <p className="mt-1 text-xs text-red-600" id={`${id}-erro`}>{erro}</p>
      ) : (
        dica && <p className="dica" id={`${id}-dica`}>{dica}</p>
      )}
    </div>
  )
}

export function CampoData({
  rotulo, dica, valor, onChange,
}: CampoBase & { valor: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div>
      <label className="rotulo" htmlFor={id}>{rotulo}</label>
      {/* input type=date nativo: o browser já localiza pt-BR e dá date picker no mobile. */}
      <input id={id} type="date" className="campo" value={valor} onChange={(e) => onChange(e.target.value)} />
      {dica && <p className="dica" id={`${id}-dica`}>{dica}</p>}
    </div>
  )
}

export function CampoSelecao<T extends string>({
  rotulo, dica, valor, opcoes, onChange,
}: CampoBase & {
  valor: T
  opcoes: ReadonlyArray<{ valor: T; rotulo: string }>
  onChange: (v: T) => void
}) {
  const id = useId()
  return (
    <div>
      <label className="rotulo" htmlFor={id}>{rotulo}</label>
      <select id={id} className="campo" value={valor} onChange={(e) => onChange(e.target.value as T)}>
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>{o.rotulo}</option>
        ))}
      </select>
      {dica && <p className="dica" id={`${id}-dica`}>{dica}</p>}
    </div>
  )
}

export function Selo({ children, tom }: { children: ReactNode; tom: 'neutro' | 'bom' | 'alerta' }) {
  const cores = {
    neutro: 'bg-slate-100 text-slate-700 ring-slate-200',
    bom: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    alerta: 'bg-amber-50 text-amber-900 ring-amber-300',
  }[tom]
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${cores}`}>
      {children}
    </span>
  )
}

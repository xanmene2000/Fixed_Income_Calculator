import { create } from 'zustand'

export type TipoProduto = 'CDB' | 'LCI' | 'LCA' | 'POUPANCA' | 'CRI' | 'CRA' | 'DEBENTURE' | 'FUNDO'
export type TipoIndexador = 'PERCENTUAL_CDI' | 'PREFIXADO' | 'IPCA_MAIS'

/**
 * O que o usuário digitou — strings cruas, possivelmente inválidas.
 *
 * O store guarda SÓ string. Nunca Decimal (não serializa, quebra persist e URL) e
 * nunca resultado: resultado é derivado, e guardá-lo criaria duas fontes da verdade
 * que divergem no primeiro bug.
 */
export interface DraftInvestimento {
  readonly id: string
  readonly tipo: TipoProduto
  readonly apelido: string
  readonly indexador: TipoIndexador
  /** Percentual do CDI ("110"), taxa prefixada ("13,5") ou spread do IPCA ("6"). */
  readonly taxa: string
  /** Só para debênture: inverte a tributação por completo. */
  readonly incentivada: boolean
  /** Só para fundo. */
  readonly taxaAdm: string
  readonly prazoFundo: 'CURTO' | 'LONGO'
}

export interface EstadoApp {
  readonly valorAplicado: string
  readonly dataInicio: string
  readonly prazoMeses: string
  readonly drafts: readonly DraftInvestimento[]
}

interface Acoes {
  setValor: (v: string) => void
  setDataInicio: (v: string) => void
  setPrazoMeses: (v: string) => void
  alterar: (id: string, campo: Partial<DraftInvestimento>) => void
  adicionar: () => void
  duplicar: (id: string) => void
  remover: (id: string) => void
}

let seq = 0
const novoId = () => `inv-${++seq}`

const novoDraft = (over: Partial<DraftInvestimento> = {}): DraftInvestimento => ({
  id: novoId(),
  tipo: 'CDB',
  apelido: '',
  indexador: 'PERCENTUAL_CDI',
  taxa: '100',
  incentivada: false,
  taxaAdm: '0,5',
  prazoFundo: 'LONGO',
  ...over,
})

/** Limite de 4: acima disso a tabela não cabe nem no desktop, e decisão real raramente tem mais de 3 candidatos. */
export const MAX_INVESTIMENTOS = 4

export const useStore = create<EstadoApp & Acoes>((set) => ({
  valorAplicado: '10000,00',
  dataInicio: '2026-07-14',
  prazoMeses: '24',
  // Abre no caso canônico: é a pergunta que o app existe para responder.
  // Sem apelido: o nome deriva dos valores e acompanha o que o usuário digitar.
  drafts: [novoDraft({ tipo: 'CDB', taxa: '110' }), novoDraft({ tipo: 'LCA', taxa: '95' })],

  setValor: (v) => set({ valorAplicado: v }),
  setDataInicio: (v) => set({ dataInicio: v }),
  setPrazoMeses: (v) => set({ prazoMeses: v }),

  alterar: (id, campo) =>
    set((s) => ({ drafts: s.drafts.map((d) => (d.id === id ? { ...d, ...campo } : d)) })),

  adicionar: () =>
    set((s) =>
      s.drafts.length >= MAX_INVESTIMENTOS ? s : { drafts: [...s.drafts, novoDraft()] },
    ),

  // Duplicar é subestimado e é o que o usuário real faz: monta o CDB, duplica,
  // troca para LCA e ajusta a taxa. Precisa estar no caminho principal.
  duplicar: (id) =>
    set((s) => {
      if (s.drafts.length >= MAX_INVESTIMENTOS) return s
      const orig = s.drafts.find((d) => d.id === id)
      if (!orig) return s
      const copia = { ...orig, id: novoId(), apelido: orig.apelido ? `${orig.apelido} (cópia)` : '' }
      const i = s.drafts.findIndex((d) => d.id === id)
      const drafts = [...s.drafts]
      drafts.splice(i + 1, 0, copia)
      return { drafts }
    }),

  remover: (id) =>
    set((s) => (s.drafts.length <= 1 ? s : { drafts: s.drafts.filter((d) => d.id !== id) })),
}))

export const podeAdicionar = () => useStore.getState().drafts.length < MAX_INVESTIMENTOS

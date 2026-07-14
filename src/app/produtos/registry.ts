import type { TipoIndexador, TipoProduto } from '../estado/store.js'

export interface Selo {
  readonly texto: string
  readonly tom: 'neutro' | 'bom' | 'alerta'
}

export interface DefinicaoProduto {
  readonly rotulo: string
  readonly descricaoCurta: string
  /** Vazio = o produto não tem taxa a informar (poupança). */
  readonly indexadores: readonly TipoIndexador[]
  readonly selos: readonly Selo[]
  readonly temTaxaAdm?: boolean
  readonly temToggleIncentivada?: boolean
}

/**
 * Registry declarativo dos produtos.
 *
 * Adicionar produto = adicionar uma entrada aqui. Nenhum `if (tipo === 'LCI')`
 * espalhado em JSX.
 *
 * NOTA IMPORTANTE: os selos aqui são rótulos de INTERFACE, não regra fiscal. A UI não
 * decide que LCI é isenta — ela renderiza `regrasAplicadas[]` e `avisos[]` que o motor
 * devolve, com fundamento legal. Se um selo contradisser o motor, o selo é que está
 * errado. Manter a lei num lugar só é o que impede a citação divergir da conta.
 */
export const REGISTRY: Readonly<Record<TipoProduto, DefinicaoProduto>> = {
  CDB: {
    rotulo: 'CDB / RDB / LC',
    descricaoCurta: 'Título bancário com garantia do FGC.',
    indexadores: ['PERCENTUAL_CDI', 'PREFIXADO', 'IPCA_MAIS'],
    selos: [
      { texto: 'FGC até R$ 250 mil', tom: 'bom' },
      { texto: 'IR regressivo', tom: 'neutro' },
    ],
  },
  LCI: {
    rotulo: 'LCI',
    descricaoCurta: 'Letra de crédito imobiliário. Isenta de IR para pessoa física.',
    indexadores: ['PERCENTUAL_CDI', 'PREFIXADO', 'IPCA_MAIS'],
    selos: [
      { texto: 'Isenta de IR (PF)', tom: 'bom' },
      { texto: 'FGC até R$ 250 mil', tom: 'bom' },
    ],
  },
  LCA: {
    rotulo: 'LCA',
    descricaoCurta: 'Letra de crédito do agronegócio. Isenta de IR para pessoa física.',
    indexadores: ['PERCENTUAL_CDI', 'PREFIXADO', 'IPCA_MAIS'],
    selos: [
      { texto: 'Isenta de IR (PF)', tom: 'bom' },
      { texto: 'FGC até R$ 250 mil', tom: 'bom' },
    ],
  },
  POUPANCA: {
    rotulo: 'Poupança',
    // Zero campos de taxa. É a decisão de UI que mostra que o app entende o produto:
    // a poupança não tem taxa a contratar, tem uma regra em lei.
    descricaoCurta: 'Rende 0,5% ao mês + TR enquanto a Selic estiver acima de 8,5% ao ano. Só rende no aniversário mensal.',
    indexadores: [],
    selos: [
      { texto: 'Isenta de IR (PF)', tom: 'bom' },
      { texto: 'FGC até R$ 250 mil', tom: 'bom' },
      { texto: 'Rende só no aniversário', tom: 'alerta' },
    ],
  },
  CRI: {
    rotulo: 'CRI',
    descricaoCurta: 'Certificado de recebíveis imobiliários. Isento de IR, mas sem FGC.',
    indexadores: ['PERCENTUAL_CDI', 'PREFIXADO', 'IPCA_MAIS'],
    selos: [
      { texto: 'Isento de IR (PF)', tom: 'bom' },
      { texto: 'SEM FGC', tom: 'alerta' },
    ],
  },
  CRA: {
    rotulo: 'CRA',
    descricaoCurta: 'Certificado de recebíveis do agronegócio. Isento de IR, mas sem FGC.',
    indexadores: ['PERCENTUAL_CDI', 'PREFIXADO', 'IPCA_MAIS'],
    selos: [
      { texto: 'Isento de IR (PF)', tom: 'bom' },
      { texto: 'SEM FGC', tom: 'alerta' },
    ],
  },
  DEBENTURE: {
    rotulo: 'Debênture',
    descricaoCurta: 'Dívida de empresa. Ser incentivada (Lei 12.431) inverte a tributação por completo.',
    indexadores: ['PERCENTUAL_CDI', 'PREFIXADO', 'IPCA_MAIS'],
    // Toggle, não tipo separado: é o campo mais caro de errar do app.
    temToggleIncentivada: true,
    selos: [{ texto: 'SEM FGC', tom: 'alerta' }],
  },
  FUNDO: {
    rotulo: 'Fundo de renda fixa',
    descricaoCurta: 'Fundo DI ou de renda fixa. Paga come-cotas em maio e novembro.',
    indexadores: ['PERCENTUAL_CDI'],
    temTaxaAdm: true,
    selos: [
      { texto: 'Come-cotas semestral', tom: 'alerta' },
      { texto: 'SEM FGC', tom: 'alerta' },
      { texto: 'IR regressivo', tom: 'neutro' },
    ],
  },
}

export const ROTULO_INDEXADOR: Readonly<Record<TipoIndexador, string>> = {
  PERCENTUAL_CDI: '% do CDI',
  PREFIXADO: 'Prefixado',
  IPCA_MAIS: 'IPCA +',
}

/** Adorno do campo de taxa. A unidade é visual, nunca digitável. */
export const SUFIXO_TAXA: Readonly<Record<TipoIndexador, string>> = {
  PERCENTUAL_CDI: '% do CDI',
  PREFIXADO: '% a.a.',
  IPCA_MAIS: '% a.a.',
}

export const TIPOS_PRODUTO = Object.keys(REGISTRY) as TipoProduto[]

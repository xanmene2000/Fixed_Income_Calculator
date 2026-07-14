import type { Decimal } from 'decimal.js'
import { D } from '@core/decimal.js'
import { toISO, type PlainDate } from '@core/date/plain-date.js'

/**
 * A fronteira Decimal -> string.
 *
 * Este é o ÚNICO lugar do app autorizado a importar `decimal.js` junto com `engine/`
 * (travado no .eslintrc). A disciplina existe para impedir que alguém "faça uma
 * continha rápida" com float no meio do caminho: aqui o Decimal vira texto e não
 * volta mais.
 *
 * Instâncias de Intl são memoizadas no módulo — criá-las dentro de um map custa caro.
 */
const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtNum = (casas: number) =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
const fmt2 = fmtNum(2)
const fmt1 = fmtNum(1)
const fmt4 = fmtNum(4)

/** Menos tipográfico (U+2212), não hífen: alinha melhor e não quebra linha. */
const MENOS = '−'

export const formatMoeda = (v: Decimal): string => fmtBRL.format(v.toNumber())

/** Com sinal explícito. Usado nas linhas de custo, onde o menos é informação. */
export const formatMoedaComSinal = (v: Decimal): string =>
  v.isNegative() ? `${MENOS}${fmtBRL.format(v.abs().toNumber())}` : fmtBRL.format(v.toNumber())

/**
 * Percentual a partir de FRAÇÃO.
 *
 * A convenção do motor é fração decimal (0,1002 = 10,02%), e a multiplicação por 100
 * acontece só aqui. É a ambiguidade que gera erro de 100× e passa despercebida em
 * review — por isso mora num lugar só, e há type-test travando o contrato.
 */
export const formatPercent = (v: Decimal, casas: 1 | 2 | 4 = 2): string => {
  const n = v.times(100).toNumber()
  const f = casas === 1 ? fmt1 : casas === 4 ? fmt4 : fmt2
  return `${f.format(n)}%`
}

/**
 * Pontos percentuais. NÃO é o mesmo que percentual.
 *
 * "A taxa subiu 2 p.p." (de 12% para 14%) é diferente de "subiu 2%" (de 12% para
 * 12,24%). Na marcação a mercado a confusão muda o resultado — daí a função separada.
 */
export const formatPontosPercentuais = (v: Decimal, casas: 1 | 2 = 2): string => {
  const n = v.times(100).toNumber()
  const f = casas === 1 ? fmt1 : fmt2
  return `${f.format(n)} p.p.`
}

export const formatNumero = (v: Decimal, casas = 2): string => fmtNum(casas).format(v.toNumber())

/** Data em pt-BR. O trânsito interno é sempre ISO. */
export const formatData = (d: PlainDate): string =>
  `${String(d.d).padStart(2, '0')}/${String(d.m).padStart(2, '0')}/${d.y}`

export const formatDataISO = (iso: string): string => {
  const [y, m, dd] = iso.split('-')
  return `${dd}/${m}/${y}`
}

/**
 * Prazo em linguagem de gente, mostrando corridos E úteis.
 *
 * Exibir os dois lado a lado mata a dúvida recorrente ("mas o CDI não é 252 dias?")
 * antes que ela vire uma dúvida sobre a corretude da conta.
 */
export function formatPrazo(diasCorridos: number, diasUteis?: number): string {
  const anos = Math.floor(diasCorridos / 365)
  const meses = Math.floor((diasCorridos % 365) / 30)

  let cabecalho: string
  if (anos >= 1) {
    cabecalho = meses > 0 ? `${anos} ano${anos > 1 ? 's' : ''} e ${meses} ${meses > 1 ? 'meses' : 'mês'}` : `${anos} ano${anos > 1 ? 's' : ''}`
  } else if (meses >= 1) {
    cabecalho = `${meses} ${meses > 1 ? 'meses' : 'mês'}`
  } else {
    cabecalho = `${diasCorridos} dia${diasCorridos !== 1 ? 's' : ''}`
  }

  const detalhe =
    diasUteis !== undefined
      ? `${diasCorridos} dias corridos · ${diasUteis} úteis`
      : `${diasCorridos} dias corridos`
  return anos >= 1 || meses >= 1 ? `${cabecalho} (${detalhe})` : detalhe
}

// ────────────────────────────────────────────────────────────────────────────────
// Entrada: string -> Decimal
// ────────────────────────────────────────────────────────────────────────────────

export type ResultadoParse = { ok: true; valor: Decimal } | { ok: false; erro: string }

/**
 * Centavos-da-direita: o padrão de campo monetário dos apps de banco.
 *
 * O usuário digita só dígitos e o valor se monta da direita para a esquerda —
 * "12345" vira R$ 123,45. Nunca briga com o cursor porque não existe posição
 * inválida: o usuário jamais digita separador.
 */
export function parseMoedaCentavos(digitado: string): Decimal {
  const digitos = digitado.replace(/\D/g, '')
  if (digitos === '') return D(0)
  return D(digitos).div(100)
}

/**
 * Campo de taxa, deliberadamente tolerante.
 *
 * A pessoa copia de todo lugar: "110", "110,5", "110.5", "110,5%" e " 110 " têm que
 * convergir. Devolve Result em vez de lançar porque string vazia, "-" e "," sozinhos
 * são estados legítimos de quem está digitando — não erros para berrar na cara.
 */
export function parseTaxa(digitado: string): ResultadoParse {
  const limpo = digitado.trim().replace('%', '').replace(/\s/g, '')
  if (limpo === '' || limpo === '-' || limpo === ',' || limpo === '.') {
    return { ok: false, erro: 'vazio' }
  }
  // Vírgula é o decimal em pt-BR; ponto também é aceito porque o usuário cola de tudo.
  const normalizado = limpo.replace(',', '.')
  if (!/^-?\d*\.?\d*$/.test(normalizado)) {
    return { ok: false, erro: 'Use apenas números, com vírgula para os decimais.' }
  }
  try {
    const v = D(normalizado)
    if (!v.isFinite()) return { ok: false, erro: 'Número inválido.' }
    return { ok: true, valor: v }
  } catch {
    return { ok: false, erro: 'Número inválido.' }
  }
}

/** Percentual digitado -> fração. "110,5" -> 1,105 */
export function parsePercentParaFracao(digitado: string): ResultadoParse {
  const r = parseTaxa(digitado)
  return r.ok ? { ok: true, valor: r.valor.div(100) } : r
}

/** Fração -> texto para o input (sem o símbolo, que é adorno visual). */
export const fracaoParaInput = (v: Decimal, casas = 2): string =>
  v.times(100).toDecimalPlaces(casas).toString().replace('.', ',')

export const dataParaInput = (d: PlainDate): string => toISO(d)

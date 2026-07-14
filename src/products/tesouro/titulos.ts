import { D, type Decimal } from '@core/decimal.js'
import type { PlainDate } from '@core/date/plain-date.js'

export type CodigoTitulo =
  | 'LTN' // Tesouro Prefixado
  | 'NTN-F' // Tesouro Prefixado com Juros Semestrais
  | 'LFT' // Tesouro Selic
  | 'NTN-B_PRINCIPAL' // Tesouro IPCA+
  | 'NTN-B' // Tesouro IPCA+ com Juros Semestrais

/** Valor nominal de resgate de todo título do Tesouro. */
export const VALOR_NOMINAL = D(1000)

/** Cupom anual por família. NTN-F paga 10% a.a.; NTN-B, 6% a.a. */
export const CUPOM_AA: Readonly<Record<string, Decimal>> = {
  'NTN-F': D('0.10'),
  'NTN-B': D('0.06'),
}

export interface TituloTesouro {
  readonly codigo: CodigoTitulo
  readonly vencimento: PlainDate
  readonly nomePublico: string
}

export const temCupomSemestral = (c: CodigoTitulo): boolean => c === 'NTN-F' || c === 'NTN-B'

/** Títulos indexados ao IPCA precisam de VNA. */
export const indexadoAoIPCA = (c: CodigoTitulo): boolean =>
  c === 'NTN-B' || c === 'NTN-B_PRINCIPAL'

/** Nome no site do Tesouro Direto -> código da B3. Usado ao ler o CSV oficial. */
export const CODIGO_POR_NOME_PUBLICO: Readonly<Record<string, CodigoTitulo>> = {
  'Tesouro Prefixado': 'LTN',
  'Tesouro Prefixado com Juros Semestrais': 'NTN-F',
  'Tesouro Selic': 'LFT',
  'Tesouro IPCA+': 'NTN-B_PRINCIPAL',
  'Tesouro IPCA+ com Juros Semestrais': 'NTN-B',
}

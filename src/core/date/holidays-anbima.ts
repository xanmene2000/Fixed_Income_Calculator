import { addDays, pd, toEpochDay, type PlainDate } from './plain-date.js'
import { pascoa } from './easter.js'

export interface Feriado {
  readonly data: PlainDate
  readonly nome: string
}

/** Ano a partir do qual 20/11 é feriado nacional (Lei 14.759/2023). */
const ANO_CONSCIENCIA_NEGRA = 2024

/**
 * Feriados nacionais bancários de um ano, na convenção ANBIMA.
 *
 * Gerados por ano em vez de tabelados: uma tabela chumbada expira em silêncio, e o
 * erro só aparece como centavos de divergência num vencimento distante.
 *
 * Escopo deliberado: só feriados nacionais. Feriados estaduais/municipais não
 * suspendem a apuração do CDI. 24/12 e 31/12 não são feriados ANBIMA (a B3 não
 * negocia, mas o CDI é apurado) — por isso não entram.
 */
export function feriadosNacionais(ano: number): Feriado[] {
  const e = pascoa(ano)

  const lista: Feriado[] = [
    { data: pd(ano, 1, 1), nome: 'Confraternização Universal' },
    { data: addDays(e, -48), nome: 'Carnaval (segunda-feira)' },
    { data: addDays(e, -47), nome: 'Carnaval (terça-feira)' },
    { data: addDays(e, -2), nome: 'Sexta-feira Santa' },
    { data: pd(ano, 4, 21), nome: 'Tiradentes' },
    { data: pd(ano, 5, 1), nome: 'Dia do Trabalho' },
    { data: addDays(e, 60), nome: 'Corpus Christi' },
    { data: pd(ano, 9, 7), nome: 'Independência do Brasil' },
    { data: pd(ano, 10, 12), nome: 'Nossa Senhora Aparecida' },
    { data: pd(ano, 11, 2), nome: 'Finados' },
    { data: pd(ano, 11, 15), nome: 'Proclamação da República' },
    { data: pd(ano, 12, 25), nome: 'Natal' },
  ]

  if (ano >= ANO_CONSCIENCIA_NEGRA) {
    lista.push({ data: pd(ano, 11, 20), nome: 'Consciência Negra' })
  }

  return lista.sort((a, b) => toEpochDay(a.data) - toEpochDay(b.data))
}

export function feriadosNoIntervalo(anoInicial: number, anoFinal: number): Feriado[] {
  const out: Feriado[] = []
  for (let ano = anoInicial; ano <= anoFinal; ano++) out.push(...feriadosNacionais(ano))
  return out
}

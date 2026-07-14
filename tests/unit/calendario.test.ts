import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { pascoa } from '@core/date/easter.js'
import { feriadosNacionais } from '@core/date/holidays-anbima.js'
import {
  criarCalendarioANBIMA,
  ForaDoCalendarioError,
  calendarioPadrao,
} from '@core/date/business-calendar.js'
import { addDays, diasCorridos, isFimDeSemana, pd, toISO, type PlainDate } from '@core/date/plain-date.js'

const cal = calendarioPadrao()
const iso = (d: PlainDate) => toISO(d)

describe('Páscoa (Butcher/Meeus)', () => {
  // Datas publicadas de Domingo de Páscoa. Ancoram os quatro feriados móveis.
  const conhecidas: Array<[number, string]> = [
    [2020, '2020-04-12'],
    [2021, '2021-04-04'],
    [2022, '2022-04-17'],
    [2023, '2023-04-09'],
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
    [2028, '2028-04-16'],
    [2029, '2029-04-01'],
    [2030, '2030-04-21'],
    [2038, '2038-04-25'], // limite superior da janela gregoriana
  ]

  it.each(conhecidas)('Páscoa de %i é %s', (ano, esperado) => {
    expect(iso(pascoa(ano))).toBe(esperado)
  })

  it('cai sempre num domingo, entre 22/03 e 25/04', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1583, max: 2500 }), (ano) => {
        const p = pascoa(ano)
        expect(new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()).toBe(0)
        const antesDe0322 = p.m === 3 && p.d < 22
        const depoisDe0425 = p.m === 4 && p.d > 25
        expect(antesDe0322 || depoisDe0425 || (p.m !== 3 && p.m !== 4)).toBe(false)
      }),
    )
  })
})

describe('feriados ANBIMA', () => {
  it('deriva os móveis de 2026 a partir da Páscoa em 05/04', () => {
    const nomes = new Map(feriadosNacionais(2026).map((f) => [f.nome, iso(f.data)]))
    expect(nomes.get('Carnaval (segunda-feira)')).toBe('2026-02-16')
    expect(nomes.get('Carnaval (terça-feira)')).toBe('2026-02-17')
    expect(nomes.get('Sexta-feira Santa')).toBe('2026-04-03')
    expect(nomes.get('Corpus Christi')).toBe('2026-06-04')
  })

  it('deriva os móveis de 2025 a partir da Páscoa em 20/04', () => {
    const nomes = new Map(feriadosNacionais(2025).map((f) => [f.nome, iso(f.data)]))
    expect(nomes.get('Carnaval (segunda-feira)')).toBe('2025-03-03')
    expect(nomes.get('Carnaval (terça-feira)')).toBe('2025-03-04')
    expect(nomes.get('Sexta-feira Santa')).toBe('2025-04-18')
    expect(nomes.get('Corpus Christi')).toBe('2025-06-19')
  })

  it('só reconhece a Consciência Negra a partir de 2024 (Lei 14.759/2023)', () => {
    const tem = (ano: number) => feriadosNacionais(ano).some((f) => f.nome === 'Consciência Negra')
    expect(tem(2023)).toBe(false)
    expect(tem(2024)).toBe(true)
    expect(tem(2026)).toBe(true)
    expect(cal.isFeriado(pd(2023, 11, 20))).toBe(false)
    expect(cal.isFeriado(pd(2024, 11, 20))).toBe(true)
  })

  it('não trata 24/12 e 31/12 como feriado (o CDI é apurado)', () => {
    expect(cal.isFeriado(pd(2026, 12, 24))).toBe(false)
    expect(cal.isFeriado(pd(2026, 12, 31))).toBe(false)
  })

  it('reconhece os fixos de 2026', () => {
    for (const [m, d] of [[1, 1], [4, 21], [5, 1], [9, 7], [10, 12], [11, 2], [11, 15], [12, 25]]) {
      expect(cal.isFeriado(pd(2026, m!, d!)), `2026-${m}-${d}`).toBe(true)
    }
  })
})

describe('contagem de dias úteis', () => {
  it('usa o intervalo [inicio, fim): inclui o início, exclui o fim', () => {
    // Esta convenção é a fonte clássica de off-by-one. 1 du de erro em 252 = 0,05% a.a.
    expect(cal.contarDiasUteis(pd(2026, 7, 14), pd(2026, 7, 14))).toBe(0)
    expect(cal.contarDiasUteis(pd(2026, 7, 14), pd(2026, 7, 15))).toBe(1)
  })

  it('pula o fim de semana: sexta a segunda é 1 dia útil', () => {
    // 17/07/2026 é sexta, 20/07 é segunda.
    expect(cal.contarDiasUteis(pd(2026, 7, 17), pd(2026, 7, 20))).toBe(1)
  })

  it('desconta feriado no meio do intervalo', () => {
    // 01/05/2026 (sexta, Dia do Trabalho): 30/04 (qui) -> 04/05 (seg) tem só 30/04.
    expect(cal.contarDiasUteis(pd(2026, 4, 30), pd(2026, 5, 4))).toBe(1)
  })

  it('conta o ano de 2026 fechando com a aritmética do calendário', () => {
    // "Base 252" é uma CONVENÇÃO de anualização, não a contagem real de nenhum ano.
    // 2026 tem 249 dias úteis: 365 − 104 (fins de semana) − 12 (feriados em dia útil).
    // Só a Proclamação da República (15/11, domingo) cai em fim de semana em 2026.
    const feriadosEmDiaUtil = feriadosNacionais(2026).filter((f) => !isFimDeSemana(f.data))
    expect(feriadosEmDiaUtil).toHaveLength(12)
    expect(cal.contarDiasUteis(pd(2026, 1, 1), pd(2027, 1, 1))).toBe(365 - 104 - 12)
    expect(cal.contarDiasUteis(pd(2026, 1, 1), pd(2027, 1, 1))).toBe(249)
  })

  it('fecha a aritmética dias corridos − fins de semana − feriados em todo ano', () => {
    for (const ano of [2024, 2025, 2026, 2027, 2028, 2030]) {
      const du = cal.contarDiasUteis(pd(ano, 1, 1), pd(ano + 1, 1, 1))
      const corridos = diasCorridos(pd(ano, 1, 1), pd(ano + 1, 1, 1))

      let fins = 0
      for (let i = 0; i < corridos; i++) if (isFimDeSemana(addDays(pd(ano, 1, 1), i))) fins++
      const feriadosUteis = feriadosNacionais(ano).filter((f) => !isFimDeSemana(f.data)).length

      expect(du, `${ano}`).toBe(corridos - fins - feriadosUteis)
      // Nenhum "dia útil" pode ser fim de semana.
      expect(cal.diasUteisEntre(pd(ano, 1, 1), pd(ano + 1, 1, 1)).some(isFimDeSemana)).toBe(false)
      // Anos reais orbitam a convenção 252 sem coincidir com ela.
      expect(du).toBeGreaterThanOrEqual(246)
      expect(du).toBeLessThanOrEqual(254)
    }
  })

  it('devolve negativo em intervalo invertido em vez de lançar', () => {
    expect(cal.contarDiasUteis(pd(2026, 7, 20), pd(2026, 7, 17))).toBe(-1)
  })
})

describe('navegação', () => {
  it('avança para o próximo dia útil e devolve o próprio se já for útil', () => {
    expect(iso(cal.proximoDiaUtil(pd(2026, 7, 18)))).toBe('2026-07-20') // sábado -> segunda
    expect(iso(cal.proximoDiaUtil(pd(2026, 7, 17)))).toBe('2026-07-17') // sexta -> sexta
    expect(iso(cal.proximoDiaUtil(pd(2026, 4, 3)))).toBe('2026-04-06') // Sexta Santa -> segunda
  })

  it('recua para o dia útil anterior', () => {
    expect(iso(cal.diaUtilAnterior(pd(2026, 7, 19)))).toBe('2026-07-17') // domingo -> sexta
    expect(iso(cal.diaUtilAnterior(pd(2026, 1, 1)))).toBe('2025-12-31') // feriado -> ano anterior
  })

  it('soma e subtrai dias úteis', () => {
    expect(iso(cal.somarDiasUteis(pd(2026, 7, 17), 1))).toBe('2026-07-20') // sexta +1 -> segunda
    expect(iso(cal.somarDiasUteis(pd(2026, 7, 14), 0))).toBe('2026-07-14')
    expect(iso(cal.somarDiasUteis(pd(2026, 7, 20), -1))).toBe('2026-07-17')
    // D+1 de liquidação partindo de uma quinta antes de feriado prolongado.
    expect(iso(cal.somarDiasUteis(pd(2026, 4, 30), 1))).toBe('2026-05-04')
  })

  it('acha o último dia útil do mês (fato gerador do come-cotas)', () => {
    // Maio e novembro são o que importa para o come-cotas.
    expect(iso(cal.ultimoDiaUtilDoMes(2026, 5))).toBe('2026-05-29') // 30-31/05 é fim de semana
    expect(iso(cal.ultimoDiaUtilDoMes(2026, 11))).toBe('2026-11-30')
    expect(iso(cal.ultimoDiaUtilDoMes(2026, 12))).toBe('2026-12-31')
    expect(iso(cal.ultimoDiaUtilDoMes(2026, 1))).toBe('2026-01-30') // 31/01 é sábado
  })

  it('lista os dias úteis do intervalo coerentemente com a contagem', () => {
    const lista = cal.diasUteisEntre(pd(2026, 7, 13), pd(2026, 7, 20))
    expect(lista.map(iso)).toEqual([
      '2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17',
    ])
    expect(lista).toHaveLength(cal.contarDiasUteis(pd(2026, 7, 13), pd(2026, 7, 20)))
  })
})

describe('limites do calendário', () => {
  it('lança em vez de errar em silêncio fora do intervalo', () => {
    const pequeno = criarCalendarioANBIMA(2026, 2026)
    expect(() => pequeno.isDiaUtil(pd(2025, 12, 31))).toThrow(ForaDoCalendarioError)
    expect(() => pequeno.isDiaUtil(pd(2027, 1, 1))).toThrow(ForaDoCalendarioError)
    expect(() => pequeno.contarDiasUteis(pd(2026, 1, 1), pd(2027, 6, 1))).toThrow(
      ForaDoCalendarioError,
    )
  })

  it('aceita o último dia como limite exclusivo da contagem', () => {
    const pequeno = criarCalendarioANBIMA(2026, 2026)
    // 249 do ano cheio menos 31/12/2026 (quinta, dia útil), que fica de fora do [ , ).
    expect(pequeno.contarDiasUteis(pd(2026, 1, 1), pd(2026, 12, 31))).toBe(248)
    expect(pequeno.isDiaUtil(pd(2026, 12, 31))).toBe(true)
  })
})

describe('propriedades do calendário', () => {
  const dataEm2026 = fc
    .integer({ min: 0, max: 364 })
    .map((n) => {
      const base = Date.UTC(2026, 0, 1) + n * 86400000
      const dt = new Date(base)
      return pd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
    })

  it('nenhum dia útil é fim de semana ou feriado', () => {
    fc.assert(
      fc.property(dataEm2026, (d) => {
        if (cal.isDiaUtil(d)) {
          expect(isFimDeSemana(d)).toBe(false)
          expect(cal.isFeriado(d)).toBe(false)
        }
      }),
    )
  })

  it('a contagem é aditiva: [a,b) + [b,c) = [a,c)', () => {
    fc.assert(
      fc.property(dataEm2026, dataEm2026, dataEm2026, (a, b, c) => {
        const ordenadas = [a, b, c].sort((x, y) => toISO(x).localeCompare(toISO(y)))
        const [i, j, k] = ordenadas as [PlainDate, PlainDate, PlainDate]
        expect(cal.contarDiasUteis(i, j) + cal.contarDiasUteis(j, k)).toBe(cal.contarDiasUteis(i, k))
      }),
    )
  })

  it('a contagem é monotônica e nunca excede os dias corridos', () => {
    fc.assert(
      fc.property(dataEm2026, fc.integer({ min: 0, max: 300 }), (d, n) => {
        const fim = new Date(Date.UTC(d.y, d.m - 1, d.d) + n * 86400000)
        const df = pd(fim.getUTCFullYear(), fim.getUTCMonth() + 1, fim.getUTCDate())
        const du = cal.contarDiasUteis(d, df)
        expect(du).toBeGreaterThanOrEqual(0)
        expect(du).toBeLessThanOrEqual(n)
      }),
    )
  })

  it('somarDiasUteis e contarDiasUteis são consistentes entre si', () => {
    fc.assert(
      fc.property(dataEm2026, fc.integer({ min: 1, max: 200 }), (d, n) => {
        const inicio = cal.proximoDiaUtil(d)
        const destino = cal.somarDiasUteis(inicio, n)
        expect(cal.isDiaUtil(destino)).toBe(true)
        expect(cal.contarDiasUteis(inicio, destino)).toBe(n)
      }),
    )
  })
})

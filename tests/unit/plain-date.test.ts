import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  addDays,
  addMonths,
  DataInvalidaError,
  diaDaSemana,
  diasCorridos,
  fromEpochDay,
  fromISO,
  isBissexto,
  isFimDeSemana,
  pd,
  toEpochDay,
  toISO,
} from '@core/date/plain-date.js'

describe('PlainDate', () => {
  it('não sofre com fuso horário (a razão de existir)', () => {
    // O bug que este módulo evita: em GMT-3, o Date nativo recua um dia.
    expect(new Date('2026-01-01').getDate()).not.toBe(1) // sanity: o ambiente é GMT-3
    expect(fromISO('2026-01-01')).toEqual({ y: 2026, m: 1, d: 1 })
  })

  it('rejeita datas inválidas em vez de normalizar em silêncio', () => {
    expect(() => pd(2026, 2, 29)).toThrow(DataInvalidaError) // 2026 não é bissexto
    expect(() => pd(2026, 13, 1)).toThrow(DataInvalidaError)
    expect(() => pd(2026, 4, 31)).toThrow(DataInvalidaError)
    expect(() => pd(2026, 0, 1)).toThrow(DataInvalidaError)
    expect(pd(2024, 2, 29)).toEqual({ y: 2024, m: 2, d: 29 }) // bissexto: válido
  })

  it('classifica anos bissextos pela regra dos 400', () => {
    expect(isBissexto(2024)).toBe(true)
    expect(isBissexto(2026)).toBe(false)
    expect(isBissexto(1900)).toBe(false) // divisível por 100, não por 400
    expect(isBissexto(2000)).toBe(true) // divisível por 400
  })

  it('ancora o epoch day corretamente', () => {
    expect(toEpochDay(pd(1970, 1, 1))).toBe(0)
    expect(toEpochDay(pd(1970, 1, 2))).toBe(1)
    expect(toEpochDay(pd(1969, 12, 31))).toBe(-1)
    expect(toEpochDay(pd(2026, 7, 14))).toBe(20648)
  })

  it('acerta o dia da semana contra datas conhecidas', () => {
    expect(diaDaSemana(pd(1970, 1, 1))).toBe(4) // quinta
    expect(diaDaSemana(pd(2026, 7, 14))).toBe(2) // terça
    expect(diaDaSemana(pd(2000, 1, 1))).toBe(6) // sábado
    expect(isFimDeSemana(pd(2026, 7, 18))).toBe(true) // sábado
    expect(isFimDeSemana(pd(2026, 7, 19))).toBe(true) // domingo
    expect(isFimDeSemana(pd(2026, 7, 17))).toBe(false) // sexta
  })

  it('conta dias corridos em [inicio, fim)', () => {
    expect(diasCorridos(pd(2026, 7, 14), pd(2026, 7, 14))).toBe(0)
    expect(diasCorridos(pd(2026, 7, 14), pd(2026, 7, 15))).toBe(1)
    expect(diasCorridos(pd(2026, 1, 1), pd(2027, 1, 1))).toBe(365)
    expect(diasCorridos(pd(2024, 1, 1), pd(2025, 1, 1))).toBe(366) // bissexto
    // O prazo que separa a faixa de 17,5% da de 15% no IR.
    expect(diasCorridos(pd(2026, 7, 14), pd(2028, 7, 3))).toBe(720)
  })

  it('grampeia o dia ao somar meses', () => {
    expect(addMonths(pd(2026, 1, 31), 1)).toEqual(pd(2026, 2, 28))
    expect(addMonths(pd(2024, 1, 31), 1)).toEqual(pd(2024, 2, 29)) // bissexto
    expect(addMonths(pd(2026, 12, 15), 1)).toEqual(pd(2027, 1, 15))
    expect(addMonths(pd(2026, 1, 15), -1)).toEqual(pd(2025, 12, 15))
    expect(addMonths(pd(2026, 7, 14), 24)).toEqual(pd(2028, 7, 14))
  })

  it('faz round-trip de ISO', () => {
    expect(toISO(pd(2026, 7, 4))).toBe('2026-07-04')
    expect(fromISO('2026-07-04')).toEqual(pd(2026, 7, 4))
    expect(() => fromISO('04/07/2026')).toThrow(DataInvalidaError)
    expect(() => fromISO('2026-7-4')).toThrow(DataInvalidaError)
  })

  describe('propriedades', () => {
    const anyDate = fc
      .date({ min: new Date('1900-01-01T12:00:00Z'), max: new Date('2200-01-01T12:00:00Z') })
      .map((dt) => pd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()))

    it('fromEpochDay ∘ toEpochDay = identidade', () => {
      // Chaves obrigatórias: o retorno de `expect` confunde o fast-check.
      fc.assert(
        fc.property(anyDate, (d) => {
          expect(fromEpochDay(toEpochDay(d))).toEqual(d)
        }),
      )
    })

    it('addDays é inversível e monotônico', () => {
      fc.assert(
        fc.property(anyDate, fc.integer({ min: -20000, max: 20000 }), (d, n) => {
          expect(addDays(addDays(d, n), -n)).toEqual(d)
          expect(diasCorridos(d, addDays(d, n))).toBe(n)
        }),
      )
    })

    it('toISO produz sempre 10 caracteres ordenáveis lexicograficamente', () => {
      fc.assert(
        fc.property(anyDate, anyDate, (a, b) => {
          const iso = toISO(a)
          expect(iso).toHaveLength(10)
          // Ordem lexicográfica de ISO tem que coincidir com a ordem cronológica.
          expect(Math.sign(toISO(a).localeCompare(toISO(b)))).toBe(
            Math.sign(toEpochDay(a) - toEpochDay(b)),
          )
        }),
      )
    })
  })
})

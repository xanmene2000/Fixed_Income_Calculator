import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  anualizar252,
  anualizar365,
  D,
  emReais,
  potencia252,
  round,
  trunc,
} from '@core/decimal.js'

describe('núcleo decimal', () => {
  it('não sofre o erro binário que motiva o módulo', () => {
    expect(0.1 + 0.2).not.toBe(0.3) // sanity: o float nativo erra
    expect(D('0.1').plus('0.2').equals('0.3')).toBe(true)
  })

  it('arredonda half-up onde toFixed erra', () => {
    // (1.005).toFixed(2) === '1.00' porque 1.005 em binário é 1.00499...
    // A Receita manda arredondar para 1.01. Daí o banimento de toFixed no motor.
    expect((1.005).toFixed(2)).toBe('1.00')
    expect(round(D('1.005'), 2).toString()).toBe('1.01')
    expect(round(D('2.675'), 2).toString()).toBe('2.68')
    expect(round(D('-1.005'), 2).toString()).toBe('-1.01')
  })

  it('distingue truncar de arredondar (CETIP trunca, Receita arredonda)', () => {
    const v = D('0.000399999999')
    expect(trunc(v, 8).toString()).toBe('0.00039999')
    expect(round(v, 8).toString()).toBe('0.0004')
    // Truncar nunca aumenta o módulo; arredondar pode.
    expect(trunc(D('0.999999'), 2).toString()).toBe('0.99')
    expect(round(D('0.999999'), 2).toString()).toBe('1')
  })

  it('calcula pow fracionário com precisão suficiente para truncar em 8 casas', () => {
    // TDI do CDI a 10,65% a.a. — o valor que a fórmula CETIP trunca em 8 casas.
    const tdi = D('0.1065').plus(1).pow(D(1).div(252)).minus(1)
    expect(tdi.toDecimalPlaces(17).toString()).toBe('0.00040167541389752')
    expect(trunc(tdi, 8).toString()).toBe('0.00040167')
    // Round-trip: elevar a 252 tem que devolver a taxa anual original.
    expect(tdi.plus(1).pow(252).minus(1).toDecimalPlaces(12).toString()).toBe('0.1065')
  })

  it('eleva à potência du/252', () => {
    expect(potencia252(D('1.12'), 252).toDecimalPlaces(10).toString()).toBe('1.12')
    expect(potencia252(D('1.12'), 0).toString()).toBe('1')
    // 126 du = meio ano útil, logo o fator é a raiz de 1,12.
    expect(potencia252(D('1.12'), 126).toDecimalPlaces(8).toString()).toBe('1.05830052')
    expect(potencia252(D('1.12'), 126).minus(D('1.12').sqrt()).abs().lt(D('1e-30'))).toBe(true)
  })

  it('anualiza em base 252 e 365', () => {
    // Um fator de 1,12 em 252 du é exatamente 12% a.a.
    expect(anualizar252(D('1.12'), 252).toDecimalPlaces(10).toString()).toBe('0.12')
    // Meio ano útil rendendo 1,12 anualiza para bem mais que 12%.
    expect(anualizar252(D('1.12'), 126).toDecimalPlaces(6).toString()).toBe('0.2544')
    expect(anualizar365(D('1.10'), 365).toDecimalPlaces(10).toString()).toBe('0.1')
    // Prazo zero ou negativo devolve zero em vez de dividir por zero.
    expect(anualizar252(D('1.12'), 0).toString()).toBe('0')
    expect(anualizar365(D('1.12'), 0).toString()).toBe('0')
  })

  it('converte para centavos só na materialização', () => {
    expect(emReais(D('12108.16666')).toString()).toBe('12108.17')
    expect(emReais(D('0.005')).toString()).toBe('0.01')
  })

  describe('propriedades', () => {
    const decimalRazoavel = fc
      .tuple(fc.integer({ min: -10_000_000, max: 10_000_000 }), fc.integer({ min: 0, max: 8 }))
      .map(([n, casas]) => D(n).div(D(10).pow(casas)))

    it('truncar nunca aumenta o valor absoluto; arredondar nunca desvia mais que meia casa', () => {
      fc.assert(
        fc.property(decimalRazoavel, fc.integer({ min: 0, max: 8 }), (v, casas) => {
          expect(trunc(v, casas).abs().lte(v.abs())).toBe(true)
          const meiaCasa = D(5).div(D(10).pow(casas + 1))
          expect(round(v, casas).minus(v).abs().lte(meiaCasa)).toBe(true)
        }),
      )
    })

    it('anualizar252 é a inversa de potencia252', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 5000 }).map((n) => D(1).plus(D(n).div(10000))), // 1.0001..1.5
          fc.integer({ min: 1, max: 2520 }),
          (taxaMais1, du) => {
            const fator = potencia252(taxaMais1, du)
            expect(anualizar252(fator, du).plus(1).minus(taxaMais1).abs().lt(D('1e-20'))).toBe(true)
          },
        ),
      )
    })
  })
})

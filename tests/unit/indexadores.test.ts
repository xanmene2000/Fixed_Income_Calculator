import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D, potencia252, UM } from '@core/decimal.js'
import { fatorDI, fatorJurosCdiMaisSpread, fatorSpread, tdi } from '@indexers/fator-di.js'
import { descreverIndexador } from '@indexers/types.js'

describe('TDI — taxa DI diária', () => {
  it('trunca em 8 casas, como manda a metodologia CETIP', () => {
    // (1 + 0,1065)^(1/252) − 1 = 0,00040167541389752...
    expect(tdi(D('0.1065')).toString()).toBe('0.00040167')
    // O 9º dígito (5) é CORTADO, não arredondado para cima.
    expect(tdi(D('0.1065')).toString()).not.toBe('0.00040168')
  })

  it('trunca também quando o dígito seguinte é alto', () => {
    // Prova que o modo é ROUND_DOWN e não ROUND_HALF_UP.
    const t = tdi(D('0.1490'))
    const exato = UM.plus(D('0.1490')).pow(D(1).div(252)).minus(UM)
    expect(t.lte(exato)).toBe(true) // truncar nunca sobe
    expect(exato.minus(t).lt(D('1e-8'))).toBe(true)
  })

  it('CDI zero produz TDI zero', () => {
    expect(tdi(D(0)).isZero()).toBe(true)
  })
})

describe('fator DI acumulado', () => {
  it('acumula 252 dias a 10,65% e fica logo abaixo da taxa anual, por causa do truncamento', () => {
    const serie = Array<ReturnType<typeof D>>(252).fill(D('0.1065'))
    const f = fatorDI(serie, UM)

    // Conferido por dois caminhos independentes (laço manual e ln/exp): 1.1064984910...
    // O fator fica ABAIXO de 1,1065 porque a TDI é truncada em 8 casas todo dia.
    // Essa perda não é bug: é a metodologia, e é o que o extrato do banco mostra.
    expect(f.toDecimalPlaces(6).toString()).toBe('1.106498')
    expect(f.lt(D('1.1065'))).toBe(true)

    // A perda anual é de ~1,5 milionésimo do capital: R$ 0,015 em R$ 10.000.
    const perda = D('1.1065').minus(f)
    expect(perda.toDecimalPlaces(9).toString()).toBe('0.000001509')
    expect(perda.lt(D('0.00001'))).toBe(true)
  })

  it('trunca o acumulado a cada dia, não só no fim', () => {
    // Com truncamento por dia o resultado é <= ao de truncar apenas no final.
    const serie = Array<ReturnType<typeof D>>(60).fill(D('0.1490'))
    const comTruncDiario = fatorDI(serie, UM)

    let semTrunc = UM
    for (const di of serie) semTrunc = semTrunc.times(UM.plus(tdi(di)))

    expect(comTruncDiario.lte(semTrunc)).toBe(true)
  })

  it('aplica o percentual sobre a TDI diária, não sobre o fator acumulado', () => {
    const serie = Array<ReturnType<typeof D>>(252).fill(D('0.1065'))
    const f110 = fatorDI(serie, D('1.10'))
    const f100 = fatorDI(serie, UM)

    // Com CDI a 10,65%, 110% do CDI rende 11,7751% a.a. (verificado por ln/exp).
    expect(f110.toDecimalPlaces(6).toString()).toBe('1.117751')
    expect(f110.gt(f100)).toBe(true)

    // O erro clássico seria multiplicar o FATOR por 1,10: daria 1,217148, ou seja
    // 21,7% a.a. — quase o dobro do correto. O percentual entra na taxa, não no fator.
    expect(f100.times(D('1.10')).toDecimalPlaces(6).toString()).toBe('1.217148')
    expect(f110.equals(f100.times(D('1.10')))).toBe(false)
  })

  it('série vazia devolve fator 1', () => {
    expect(fatorDI([], D('1.10')).toString()).toBe('1')
  })

  it('110% do CDI NÃO equivale a CDI + 1,065% (são multiplicativos, não aditivos)', () => {
    // O erro de modelagem mais comum em calculadora caseira.
    const serie = Array<ReturnType<typeof D>>(252).fill(D('0.1065'))
    const percentual = fatorDI(serie, D('1.10'))
    const spread = fatorJurosCdiMaisSpread(serie, D('0.01065'))
    expect(percentual.toDecimalPlaces(4).equals(spread.toDecimalPlaces(4))).toBe(false)
  })
})

describe('fator de spread (CDI + x%)', () => {
  it('trunca em 9 casas e capitaliza em base 252', () => {
    expect(fatorSpread(D('0.02'), 252).toDecimalPlaces(6).toString()).toBe('1.02')
    expect(fatorSpread(D('0.02'), 0).toString()).toBe('1')
    expect(fatorSpread(D('0.02'), -5).toString()).toBe('1')
  })

  it('compõe CDI + spread multiplicativamente', () => {
    const serie = Array<ReturnType<typeof D>>(252).fill(D('0.1065'))
    const f = fatorJurosCdiMaisSpread(serie, D('0.02'))
    // ≈ 1,106479 × 1,02
    expect(f.toDecimalPlaces(4).toString()).toBe('1.1286')
  })
})

describe('descrição do indexador', () => {
  it.each([
    [{ tipo: 'PREFIXADO', taxaAA: D('0.125') } as const, '12,5% a.a. prefixado'],
    [{ tipo: 'PERCENTUAL_CDI', percentual: D('1.10') } as const, '110% do CDI'],
    [{ tipo: 'CDI_MAIS', spreadAA: D('0.02') } as const, 'CDI + 2% a.a.'],
    [{ tipo: 'SELIC_MAIS', spreadAA: D('0.0005') } as const, 'Selic + 0,05% a.a.'],
    [{ tipo: 'IPCA_MAIS', spreadAA: D('0.06') } as const, 'IPCA + 6% a.a.'],
    [{ tipo: 'TR_MAIS', spreadAA: D('0.005') } as const, 'TR + 0,5% a.a.'],
    [{ tipo: 'POUPANCA' } as const, 'Poupança'],
  ])('descreve %j', (ix, esperado) => {
    expect(descreverIndexador(ix)).toBe(esperado)
  })
})

describe('propriedades dos fatores', () => {
  const cdiRazoavel = fc.integer({ min: 0, max: 3000 }).map((n) => D(n).div(10000)) // 0% a 30%
  const dias = fc.integer({ min: 0, max: 1260 })

  it('o fator DI nunca encolhe o capital (CDI >= 0)', () => {
    fc.assert(
      fc.property(cdiRazoavel, fc.integer({ min: 0, max: 500 }), (cdi, n) => {
        const serie = Array<ReturnType<typeof D>>(n).fill(cdi)
        expect(fatorDI(serie, UM).gte(UM)).toBe(true)
      }),
    )
  })

  it('o fator DI é monotônico no prazo e no percentual', () => {
    fc.assert(
      fc.property(cdiRazoavel, fc.integer({ min: 1, max: 300 }), (cdi, n) => {
        const menor = Array<ReturnType<typeof D>>(n).fill(cdi)
        const maior = Array<ReturnType<typeof D>>(n + 1).fill(cdi)
        expect(fatorDI(maior, UM).gte(fatorDI(menor, UM))).toBe(true)
        expect(fatorDI(menor, D('1.10')).gte(fatorDI(menor, UM))).toBe(true)
      }),
    )
  })

  it('o truncamento nunca faz o fator exceder o cálculo exato', () => {
    fc.assert(
      fc.property(cdiRazoavel, fc.integer({ min: 1, max: 252 }), (cdi, n) => {
        const serie = Array<ReturnType<typeof D>>(n).fill(cdi)
        const exato = potencia252(UM.plus(cdi), n)
        // Truncar a TDI a cada dia só pode puxar o fator para baixo.
        expect(fatorDI(serie, UM).lte(exato.plus(D('1e-9')))).toBe(true)
      }),
    )
  })

  it('fatorSpread é equivalente a (1+s)^(n/252)', () => {
    fc.assert(
      fc.property(cdiRazoavel, dias, (s, n) => {
        if (n <= 0) return
        const esperado = potencia252(UM.plus(s), n)
        expect(fatorSpread(s, n).minus(esperado).abs().lt(D('1e-8'))).toBe(true)
      }),
    )
  })
})

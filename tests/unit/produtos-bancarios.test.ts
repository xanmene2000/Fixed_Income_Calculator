import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D, txt, ZERO } from '@core/decimal.js'
import { addDays, pd } from '@core/date/plain-date.js'
import { calendarioPadrao } from '@core/date/business-calendar.js'
import { marketDataConstante } from '@market/market-data.js'
import { simular, SimulacaoInvalidaError } from '@products/engine.js'
import type { Investimento } from '@products/types.js'

const CDI = D('0.1065') // 10,65% a.a.
const market = marketDataConstante({ cdi: CDI })
const cal = calendarioPadrao()
const APLICACAO = pd(2026, 7, 14)
const DOIS_ANOS = pd(2028, 7, 14)

const cdb = (over: Partial<Investimento> = {}): Investimento =>
  ({
    id: 'cdb',
    classe: 'CDB',
    valorAplicado: D('10000'),
    dataAplicacao: APLICACAO,
    dataVencimento: DOIS_ANOS,
    indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('1.10') },
    ...over,
  }) as Investimento

describe('CDB pós-fixado', () => {
  const r = simular(cdb(), { market })

  it('rende 110% do CDI em base 252 e desconta IR de 15%', () => {
    // 14/07/2026 a 14/07/2028 são 731 dias corridos, não 730: 2028 é bissexto e o
    // 29/02 cai dentro da janela. Passa de 720, então a faixa é a de 15%.
    expect(r.diasCorridos).toBe(731)
    expect(r.diasUteis).toBe(502)
    expect(r.diasUteis).toBe(cal.contarDiasUteis(APLICACAO, DOIS_ANOS))
    expect(r.aliquotaIRNominal.toString()).toBe('0.15')
    expect(r.custos.iof.isZero()).toBe(true)
  })

  it('fecha a conta: bruto − IOF − IR = líquido', () => {
    expect(r.valorBruto.minus(r.custos.total).equals(r.valorLiquido)).toBe(true)
    expect(r.rendimentoBruto.equals(r.valorBruto.minus(r.valorAplicado))).toBe(true)
    expect(r.custos.total.equals(r.custos.ir.plus(r.custos.iof))).toBe(true)
  })

  it('materializa o rendimento uma vez só, em reais com 2 casas', () => {
    expect(r.valorBruto.decimalPlaces()).toBeLessThanOrEqual(2)
    expect(r.valorLiquido.decimalPlaces()).toBeLessThanOrEqual(2)
    expect(r.custos.ir.decimalPlaces()).toBeLessThanOrEqual(2)
  })

  it('marca o resultado como projeção (CDI futuro é premissa, não fato)', () => {
    expect(r.procedencia).toBe('PROJETADO')
    expect(r.avisos.some((a) => a.tipo === 'PROJECAO')).toBe(true)
  })

  it('produz memória de cálculo auditável em cada evento', () => {
    expect(r.eventos.map((e) => e.tipo)).toEqual(['APLICACAO', 'RENDIMENTO', 'IR', 'RESGATE'])
    expect(r.eventos.find((e) => e.tipo === 'RENDIMENTO')!.memoria).toContain('CETIP')
    expect(r.eventos.find((e) => e.tipo === 'IR')!.memoria).toContain('acima de 720')
    expect(r.regrasAplicadas[0]!.fundamentoLegal).toBe('Lei 11.033/2004, art. 1º')
  })

  it('acumula 24,83% bruto em 502 dias úteis a 110% do CDI', () => {
    // Conferido por ln/exp, caminho independente do fatorDI: 1.24826325 em 502 du.
    expect(r.rentabilidade.bruta.times(100).toDecimalPlaces(2).toString()).toBe('24.83')
    // Depois do IR de 15%, sobra ~10,09% a.a. — abaixo dos 11,78% brutos de 110% do CDI.
    expect(r.rentabilidade.liquidaAA252.times(100).toDecimalPlaces(2).toString()).toBe('10.09')
    expect(r.valorLiquido.toString()).toBe('12110.24')
  })
})

describe('LCI/LCA: a isenção é o produto', () => {
  const lca = cdb({
    id: 'lca',
    classe: 'LCA',
    indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('0.95') },
  })
  const r = simular(lca, { market })

  it('não paga IR nem IOF', () => {
    expect(r.custos.ir.isZero()).toBe(true)
    expect(r.custos.iof.isZero()).toBe(true)
    expect(r.custos.total.isZero()).toBe(true)
    expect(r.valorLiquido.equals(r.valorBruto)).toBe(true)
    expect(r.regrasAplicadas[0]!.fundamentoLegal).toBe('Lei 11.033/2004, art. 3º')
  })

  it('LCA de 95% bate um CDB de 110% no líquido — o caso canônico', () => {
    // É a pergunta que o app existe para responder.
    const rCdb = simular(cdb(), { market })
    expect(r.rendimentoLiquido.gt(rCdb.rendimentoLiquido)).toBe(true)

    // O gross-up explica: 95% isento equivale a 95%/0,85 = 111,76% do CDI bruto.
    const equivalente = D('0.95').div(D(1).minus(D('0.15')))
    expect(equivalente.times(100).toDecimalPlaces(2).toString()).toBe('111.76')
    expect(equivalente.gt(D('1.10'))).toBe(true) // e 111,76% > 110%: a LCA ganha
  })
})

describe('IOF: o resgate antes de 30 dias', () => {
  it('em D+29 cobra 3% do rendimento e ainda devolve mais que o aplicado', () => {
    const r = simular(cdb({ dataVencimento: addDays(APLICACAO, 29) }), { market })
    expect(r.diasCorridos).toBe(29)
    expect(r.custos.iof.gt(ZERO)).toBe(true)
    expect(r.aliquotaIRNominal.toString()).toBe('0.225')
    // O IOF morde o rendimento, nunca o principal.
    expect(r.valorLiquido.gt(r.valorAplicado)).toBe(true)
    expect(r.avisos.some((a) => a.tipo === 'IOF')).toBe(true)
  })

  it('em D+1 o IOF leva 96% do rendimento, e mesmo assim não há prejuízo', () => {
    const r = simular(cdb({ dataVencimento: addDays(APLICACAO, 1) }), { market })
    expect(r.valorLiquido.gt(r.valorAplicado)).toBe(true)
    expect(r.custos.iof.div(r.rendimentoBruto).toDecimalPlaces(2).toString()).toBe('0.96')
  })

  it('em D+30 o IOF zera', () => {
    const r = simular(cdb({ dataVencimento: addDays(APLICACAO, 30) }), { market })
    expect(r.custos.iof.isZero()).toBe(true)
    expect(r.avisos.some((a) => a.tipo === 'IOF')).toBe(false)
  })

  it('LCI não paga IOF nem em prazo curto', () => {
    const r = simular(cdb({ classe: 'LCI', dataVencimento: addDays(APLICACAO, 5) }), { market })
    expect(r.custos.iof.isZero()).toBe(true)
    expect(r.custos.ir.isZero()).toBe(true)
  })
})

describe('crédito privado', () => {
  it('debênture incentivada é isenta; comum é tributada', () => {
    const base = { ...cdb(), classe: 'DEBENTURE' as const, id: 'deb' }
    const inc = simular({ ...base, incentivada: true } as Investimento, { market })
    const comum = simular({ ...base, incentivada: false } as Investimento, { market })

    expect(inc.custos.ir.isZero()).toBe(true)
    expect(comum.custos.ir.gt(ZERO)).toBe(true)
    expect(inc.rendimentoLiquido.gt(comum.rendimentoLiquido)).toBe(true)
    expect(inc.regrasAplicadas[0]!.fundamentoLegal).toBe('Lei 12.431/2011, art. 2º')
  })

  it('avisa que CRI/CRA/debênture não têm FGC', () => {
    for (const classe of ['CRI', 'CRA', 'DEBENTURE'] as const) {
      const inv = { ...cdb(), classe, id: 'x', incentivada: true, incentivado: true } as Investimento
      expect(simular(inv, { market }).avisos.some((a) => a.tipo === 'SEM_FGC'), classe).toBe(true)
    }
    expect(simular(cdb(), { market }).avisos.some((a) => a.tipo === 'SEM_FGC')).toBe(false)
  })
})

describe('prefixado', () => {
  it('não depende de dado de mercado e não vira projeção', () => {
    const r = simular(cdb({ indexador: { tipo: 'PREFIXADO', taxaAA: D('0.13') } }), {
      market: marketDataConstante({}), // sem nenhuma série: prefixado não precisa
    })
    expect(r.procedencia).toBe('INFORMADO')
    expect(r.avisos.some((a) => a.tipo === 'PROJECAO')).toBe(false)
    // 1,13^(502/252) = 1.27566203, conferido por ln/exp.
    expect(r.rentabilidade.bruta.times(100).toDecimalPlaces(2).toString()).toBe('27.57')
  })
})

describe('validação de entrada', () => {
  it('recusa resgate anterior à aplicação', () => {
    expect(() => simular(cdb({ dataVencimento: addDays(APLICACAO, -1) }), { market })).toThrow(
      SimulacaoInvalidaError,
    )
  })

  it('recusa valor aplicado não positivo', () => {
    expect(() => simular(cdb({ valorAplicado: ZERO }), { market })).toThrow(SimulacaoInvalidaError)
    expect(() => simular(cdb({ valorAplicado: D('-100') }), { market })).toThrow(SimulacaoInvalidaError)
  })

  it('aceita resgate no mesmo dia (fator 1, sem rendimento)', () => {
    const r = simular(cdb({ dataVencimento: APLICACAO }), { market })
    expect(r.rendimentoBruto.isZero()).toBe(true)
    expect(r.valorLiquido.equals(r.valorAplicado)).toBe(true)
    expect(r.rentabilidade.liquidaAA252.isZero()).toBe(true)
  })

  it('honra resgate antecipado por ctx.dataResgate', () => {
    const r = simular(cdb(), { market, dataResgate: addDays(APLICACAO, 200) })
    expect(r.diasCorridos).toBe(200)
    expect(r.aliquotaIRNominal.toString()).toBe('0.2') // faixa 181-360
  })
})

describe('propriedades da simulação', () => {
  const valor = fc.integer({ min: 100, max: 1_000_000 }).map((n) => D(n))
  const prazo = fc.integer({ min: 1, max: 2000 })
  const pctCdi = fc.integer({ min: 50, max: 150 }).map((n) => D(n).div(100))

  it('renda fixa nominal com CDI positivo nunca devolve menos que o aplicado', () => {
    fc.assert(
      fc.property(valor, prazo, pctCdi, (v, dias, p) => {
        const r = simular(
          cdb({
            valorAplicado: v,
            dataVencimento: addDays(APLICACAO, dias),
            indexador: { tipo: 'PERCENTUAL_CDI', percentual: p },
          }),
          { market },
        )
        expect(r.valorLiquido.gte(r.valorAplicado), `${txt(v)} por ${dias}d a ${txt(p)}`).toBe(true)
        expect(r.rendimentoLiquido.lte(r.rendimentoBruto)).toBe(true)
      }),
    )
  })

  it('a conta sempre fecha: bruto − custos = líquido', () => {
    fc.assert(
      fc.property(valor, prazo, pctCdi, (v, dias, p) => {
        const r = simular(
          cdb({
            valorAplicado: v,
            dataVencimento: addDays(APLICACAO, dias),
            indexador: { tipo: 'PERCENTUAL_CDI', percentual: p },
          }),
          { market },
        )
        expect(r.valorBruto.minus(r.custos.total).equals(r.valorLiquido)).toBe(true)
      }),
    )
  })

  it('o isento sempre rende mais que o tributado de mesma taxa', () => {
    fc.assert(
      fc.property(prazo, pctCdi, (dias, p) => {
        const args = { dataVencimento: addDays(APLICACAO, dias), indexador: { tipo: 'PERCENTUAL_CDI' as const, percentual: p } }
        const t = simular(cdb(args), { market })
        const i = simular(cdb({ ...args, classe: 'LCI' }), { market })
        expect(i.rendimentoLiquido.gte(t.rendimentoLiquido)).toBe(true)
      }),
    )
  })

  it('mais prazo, mais dinheiro (monotonicidade líquida)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 31, max: 1000 }), fc.integer({ min: 1, max: 1000 }), (a, delta) => {
        const curto = simular(cdb({ dataVencimento: addDays(APLICACAO, a) }), { market })
        const longo = simular(cdb({ dataVencimento: addDays(APLICACAO, a + delta) }), { market })
        expect(longo.valorLiquido.gte(curto.valorLiquido)).toBe(true)
      }),
    )
  })
})

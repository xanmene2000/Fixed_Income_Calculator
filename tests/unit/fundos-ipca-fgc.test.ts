import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D, ZERO } from '@core/decimal.js'
import { calendarioPadrao } from '@core/date/business-calendar.js'
import { addDays, pd, toISO } from '@core/date/plain-date.js'
import { marketDataConstante } from '@market/market-data.js'
import { fatorIPCA, fatorIPCAMaisSpread, aniversarioIPCAVigente, calcularVNA } from '@indexers/fator-ipca.js'
import { datasComeCotas, simularFundo } from '@products/fundos.js'
import { coberturaFGC, TETO_POR_INSTITUICAO } from '@fgc/cobertura.js'
import { simular } from '@products/engine.js'
import type { Investimento } from '@products/types.js'

const cal = calendarioPadrao()
const CDI = D('0.1065')
const market = marketDataConstante({ cdi: CDI, ipcaMensal: D('0.004') }) // ~4,9% a.a.

describe('IPCA', () => {
  it('o aniversário vigente é o dia 15 do mês (ou do anterior, se ainda não chegou)', () => {
    expect(toISO(aniversarioIPCAVigente(pd(2026, 7, 20)))).toBe('2026-07-15')
    expect(toISO(aniversarioIPCAVigente(pd(2026, 7, 15)))).toBe('2026-07-15')
    expect(toISO(aniversarioIPCAVigente(pd(2026, 7, 14)))).toBe('2026-06-15')
  })

  it('acumula ciclos cheios de 15 a 15 sem pro-rata', () => {
    const f = fatorIPCA(market, cal, pd(2026, 7, 15), pd(2027, 7, 15))
    // 12 ciclos cheios a 0,4% = (1,004)^12 = 1,04907
    expect(f.fator.toDecimalPlaces(5).toString()).toBe('1.04907')
    expect(f.memoria).toContain('12 ciclo(s)')
  })

  it('rateia a ponta parcial em dias úteis, não anualiza', () => {
    // Meio ciclo rende aproximadamente a raiz do IPCA do mês — não 0,4%^(du/252),
    // que seria inflação anualizada e daria um número absurdo.
    const meio = fatorIPCA(market, cal, pd(2026, 7, 15), pd(2026, 8, 1))
    expect(meio.fator.gt(D(1))).toBe(true)
    expect(meio.fator.lt(D('1.004'))).toBe(true) // menos que o ciclo cheio
    // Sanidade: um mês parcial jamais pode render mais que ~0,4%.
    expect(meio.fator.minus(1).lt(D('0.004'))).toBe(true)
  })

  it('período nulo devolve fator 1', () => {
    expect(fatorIPCA(market, cal, pd(2026, 7, 15), pd(2026, 7, 15)).fator.toString()).toBe('1')
  })

  it('IPCA + spread é MULTIPLICATIVO, não aditivo', () => {
    const f = fatorIPCAMaisSpread(market, cal, pd(2026, 7, 15), pd(2027, 7, 15), D('0.06'))
    const ipca = fatorIPCA(market, cal, pd(2026, 7, 15), pd(2027, 7, 15))

    // Somar daria 4,907% + 6% = 10,907%. O correto é multiplicar: 11,15%.
    const aditivoErrado = ipca.fator.minus(1).plus(D('0.06'))
    expect(f.fator.minus(1).gt(aditivoErrado)).toBe(true)

    // 11,15% e não 11,20%: o ano de 15/07/2026 a 15/07/2027 tem 250 dias úteis, não
    // 252, então o spread entra como 1,06^(250/252). Mais uma vez, 252 é convenção.
    expect(cal.contarDiasUteis(pd(2026, 7, 15), pd(2027, 7, 15))).toBe(250)
    expect(f.fator.minus(1).times(100).toDecimalPlaces(2).toString()).toBe('11.15')
  })

  it('marca como projetado quando o IPCA é estimado', () => {
    expect(fatorIPCA(market, cal, pd(2026, 7, 15), pd(2027, 7, 15)).procedencia).toBe('PROJETADO')
  })

  it('o VNA ancora num valor publicado e projeta dali', () => {
    const { vna } = calcularVNA({
      vnaBase: D('4500'),
      dataBase: pd(2026, 7, 15),
      dataAlvo: pd(2027, 7, 15),
      market,
      calendario: cal,
    })
    expect(vna.toDecimalPlaces(2).toString()).toBe('4720.82') // 4500 × 1,0490703 = 4720,8165
    expect(vna.decimalPlaces()).toBeLessThanOrEqual(6) // VNA arredonda em 6 casas
  })

  it('um CDB IPCA+ atravessa o engine e paga IR normalmente', () => {
    const inv: Investimento = {
      id: 'cdb-ipca', classe: 'CDB',
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 15), dataVencimento: pd(2028, 7, 15),
      indexador: { tipo: 'IPCA_MAIS', spreadAA: D('0.06') },
    }
    const r = simular(inv, { market })
    expect(r.valorBruto.gt(r.valorAplicado)).toBe(true)
    expect(r.custos.ir.gt(ZERO)).toBe(true)
    expect(r.aliquotaIRNominal.toString()).toBe('0.15')
    expect(r.avisos.some((a) => a.tipo === 'PROJECAO')).toBe(true)
  })
})

describe('come-cotas', () => {
  it('cai no último dia útil de maio e novembro', () => {
    const datas = datasComeCotas(pd(2026, 7, 14), pd(2028, 7, 14), cal)
    expect(datas.map(toISO)).toEqual(['2026-11-30', '2027-05-31', '2027-11-30', '2028-05-31'])
  })

  it('não ocorre em período curto que não cruza maio nem novembro', () => {
    expect(datasComeCotas(pd(2026, 7, 14), pd(2026, 9, 14), cal)).toHaveLength(0)
  })
})

describe('fundo DI', () => {
  const args = {
    valorAplicado: D('10000'),
    dataAplicacao: pd(2026, 7, 14),
    dataResgate: pd(2028, 7, 14),
    indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('1.00') } as const,
    prazoFundo: 'LONGO' as const,
    taxaAdmAA: D('0.005'),
    market,
    calendario: cal,
  }

  it('cobra come-cotas 4 vezes em 2 anos', () => {
    const r = simularFundo(args)
    const cc = r.eventos.filter((e) => e.tipo === 'COME_COTAS')
    expect(cc).toHaveLength(4)
    expect(r.comeCotasTotal.gt(ZERO)).toBe(true)
  })

  it('o come-cotas é cobrado em COTAS: a quantidade cai, a cota não muda', () => {
    const r = simularFundo(args)
    // Começou com 10.000 cotas (cota = 1); o come-cotas reduziu a quantidade.
    expect(r.cotasFinais.lt(D('10000'))).toBe(true)
    expect(r.eventos.find((e) => e.tipo === 'COME_COTAS')!.memoria).toContain('a quantidade cai')
  })

  it('a taxa de administração está embutida na cota e reduz o bruto', () => {
    const r = simularFundo(args)
    expect(r.valorBruto.lt(r.valorBrutoSemTaxa)).toBe(true)
    expect(r.taxaAdm.gt(ZERO)).toBe(true)

    const semTaxa = simularFundo({ ...args, taxaAdmAA: ZERO })
    expect(semTaxa.valorBruto.gt(r.valorBruto)).toBe(true)
  })

  it('taxa de administração ZERO custa exatamente zero', () => {
    // Trava contra o bug que este teste pegou: derivar a taxa de administração por
    // "bruto sem taxa − bruto − come-cotas" atribuía a ela o custo de oportunidade
    // do come-cotas (as cotas retiradas deixam de render), e dava taxa positiva
    // mesmo num fundo sem taxa nenhuma.
    const semTaxa = simularFundo({ ...args, taxaAdmAA: ZERO })
    expect(semTaxa.taxaAdm.isZero()).toBe(true)
    expect(semTaxa.comeCotasTotal.gt(ZERO)).toBe(true) // e houve come-cotas
  })

  it('o custo da taxa cresce monotonicamente com a taxa', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 300 }), fc.integer({ min: 1, max: 200 }), (base, delta) => {
        const menor = simularFundo({ ...args, taxaAdmAA: D(base).div(10000) })
        const maior = simularFundo({ ...args, taxaAdmAA: D(base + delta).div(10000) })
        expect(maior.taxaAdm.gte(menor.taxaAdm)).toBe(true)
        expect(maior.valorLiquido.lte(menor.valorLiquido)).toBe(true)
      }),
      { numRuns: 12 },
    )
  })

  it('o come-cotas antecipa imposto e por isso o fundo perde do CDB de mesma taxa', () => {
    // A comparação honesta que o app precisa fazer: mesmo indexador, mesmo prazo.
    const fundo = simularFundo({ ...args, taxaAdmAA: ZERO })
    const cdb: Investimento = {
      id: 'cdb', classe: 'CDB',
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14), dataVencimento: pd(2028, 7, 14),
      indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('1.00') },
    }
    const rCdb = simular(cdb, { market })
    // Ambos pagam 15% no fim, mas o fundo pagou parte antes — e o que saiu não rendeu.
    expect(fundo.valorLiquido.lt(rCdb.valorLiquido)).toBe(true)
    expect(fundo.comeCotasTotal.gt(ZERO)).toBe(true)
  })

  it('fundo de curto prazo paga come-cotas a 20%, longo a 15%', () => {
    const longo = simularFundo({ ...args, taxaAdmAA: ZERO })
    const curto = simularFundo({ ...args, taxaAdmAA: ZERO, prazoFundo: 'CURTO' })
    expect(curto.comeCotasTotal.gt(longo.comeCotasTotal)).toBe(true)
    expect(curto.valorLiquido.lt(longo.valorLiquido)).toBe(true)
  })

  it('sem come-cotas no período, o IR do resgate é o da tabela regressiva', () => {
    const r = simularFundo({ ...args, dataResgate: pd(2026, 9, 14), taxaAdmAA: ZERO })
    expect(r.comeCotasTotal.isZero()).toBe(true)
    expect(r.aliquotaIRResgate.toString()).toBe('0.225') // 62 dias
    expect(r.irResgate.gt(ZERO)).toBe(true)
  })

  it('a conta fecha: bruto − come-cotas − IR do resgate = líquido', () => {
    const r = simularFundo(args)
    expect(r.valorBruto.minus(r.irResgate).equals(r.valorLiquido)).toBe(true)
    // O come-cotas já saiu do bruto (foi cobrado em cotas ao longo do caminho).
    expect(r.rendimentoLiquido.equals(r.valorLiquido.minus(r.valorAplicado))).toBe(true)
  })

  it('recusa resgate anterior à aplicação', () => {
    expect(() => simularFundo({ ...args, dataResgate: pd(2026, 7, 13) })).toThrow(RangeError)
  })

  it('nunca devolve menos que o aplicado com CDI positivo, em qualquer prazo', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1200 }), (dias) => {
        const r = simularFundo({ ...args, taxaAdmAA: ZERO, dataResgate: addDays(args.dataAplicacao, dias) })
        expect(r.valorLiquido.gte(r.valorAplicado), `${dias} dias`).toBe(true)
        expect(r.cotasFinais.lte(D('10000'))).toBe(true) // come-cotas só reduz cotas
      }),
      { numRuns: 20 },
    )
  })

  it('taxa de administração alta pode fazer o fundo perder para o CDI', () => {
    // Comparação que o app precisa deixar visível: 2% de taxa num fundo que rende
    // 100% do CDI come boa parte do rendimento.
    const cara = simularFundo({ ...args, taxaAdmAA: D('0.02') })
    const barata = simularFundo({ ...args, taxaAdmAA: D('0.002') })
    expect(cara.valorLiquido.lt(barata.valorLiquido)).toBe(true)
    expect(cara.taxaAdm.gt(barata.taxaAdm)).toBe(true)
  })
})

describe('cobertura do FGC', () => {
  it('cobre CDB, LCI, LCA e poupança até R$ 250 mil', () => {
    for (const classe of ['CDB', 'LCI', 'LCA', 'POUPANCA'] as const) {
      const c = coberturaFGC({ classe, valorNoVencimento: D('200000') })
      expect(c.coberto, classe).toBe(true)
      expect(c.valorDescoberto.isZero()).toBe(true)
    }
  })

  it('o teto vale para o valor NO VENCIMENTO, não para o aportado', () => {
    // Quem aplica R$ 240 mil por 2 anos estoura o teto antes de vencer.
    const c = coberturaFGC({ classe: 'CDB', valorNoVencimento: D('290000') })
    expect(c.valorCoberto.toString()).toBe('250000')
    expect(c.valorDescoberto.toString()).toBe('40000')
    expect(c.aviso).toContain('valor final, não para o aportado')
  })

  it('soma o que o CPF já tem na mesma instituição', () => {
    // Dois CDBs do mesmo banco não têm R$ 250 mil de cobertura cada.
    const c = coberturaFGC({
      classe: 'CDB',
      valorNoVencimento: D('150000'),
      outrosNaInstituicao: D('150000'),
    })
    expect(c.valorDescoberto.toString()).toBe('50000') // 300 mil − 250 mil
    expect(c.valorCoberto.toString()).toBe('100000')
  })

  it('avisa que CRI, CRA e debênture não têm FGC', () => {
    for (const classe of ['CRI', 'CRA', 'DEBENTURE'] as const) {
      const c = coberturaFGC({ classe, valorNoVencimento: D('10000') })
      expect(c.coberto, classe).toBe(false)
      expect(c.aviso).toContain('não conta com a cobertura do FGC')
    }
  })

  it('não trata a ausência de FGC no Tesouro como defeito', () => {
    // Avisar "sem garantia" no ativo mais seguro do país seria enganoso.
    const c = coberturaFGC({ classe: 'TESOURO', valorNoVencimento: D('500000') })
    expect(c.coberto).toBe(false)
    expect(c.aviso).toContain('não precisa')
    expect(c.aviso).toContain('menor risco de crédito')
  })

  it('coberto + descoberto = total, sempre', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2_000_000 }).map((n) => D(n)),
        fc.integer({ min: 0, max: 2_000_000 }).map((n) => D(n)),
        (valor, outros) => {
          const c = coberturaFGC({ classe: 'CDB', valorNoVencimento: valor, outrosNaInstituicao: outros })
          expect(c.valorCoberto.plus(c.valorDescoberto).equals(valor)).toBe(true)
          expect(c.valorCoberto.gte(ZERO)).toBe(true)
          expect(c.valorDescoberto.gte(ZERO)).toBe(true)
          expect(c.valorCoberto.lte(TETO_POR_INSTITUICAO)).toBe(true)
        },
      ),
    )
  })
})

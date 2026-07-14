import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D } from '@core/decimal.js'
import { addDays, pd } from '@core/date/plain-date.js'
import { marketDataConstante } from '@market/market-data.js'
import { comparar } from '@compare/comparador.js'
import { grossDown, grossUp, percentualCdiEquivalente } from '@compare/gross-up.js'
import type { Investimento } from '@products/types.js'

const market = marketDataConstante({ cdi: D('0.1065') })
const APLICACAO = pd(2026, 7, 14)
const VENC = pd(2028, 7, 14) // 731 dias corridos => IR de 15%

const CDB_110: Investimento = {
  id: 'cdb', apelido: 'CDB de 110% do CDI', classe: 'CDB',
  valorAplicado: D('10000'), dataAplicacao: APLICACAO, dataVencimento: VENC,
  indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('1.10') },
}
const LCA_95: Investimento = {
  id: 'lca', apelido: 'LCA de 95% do CDI', classe: 'LCA',
  valorAplicado: D('10000'), dataAplicacao: APLICACAO, dataVencimento: VENC,
  indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('0.95') },
}

describe('gross-up', () => {
  it('traduz 95% isento em 111,76% do CDI tributado a 15%', () => {
    // A conta que responde a pergunta central do app.
    expect(grossUp(D('0.95'), D('0.15')).times(100).toDecimalPlaces(2).toString()).toBe('111.76')
    expect(grossUp(D('0.95'), D('0.225')).times(100).toDecimalPlaces(2).toString()).toBe('122.58')
  })

  it('grossDown desfaz o grossUp', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 300 }).map((n) => D(n).div(100)),
        fc.constantFrom(D('0.225'), D('0.20'), D('0.175'), D('0.15')),
        (taxa, aliq) => {
          expect(grossDown(grossUp(taxa, aliq), aliq).minus(taxa).abs().lt(D('1e-25'))).toBe(true)
        },
      ),
    )
  })

  it('recusa alíquota de 100% em vez de dividir por zero', () => {
    expect(() => grossUp(D('0.95'), D(1))).toThrow(RangeError)
  })

  it('não devolve percentual do CDI quando o CDI é zero', () => {
    expect(percentualCdiEquivalente(D('1.10'), D(1))).toBeUndefined()
  })
})

describe('comparador: o caso canônico CDB 110% × LCA 95%', () => {
  const c = comparar([CDB_110, LCA_95], { market })

  it('a LCA ganha, apesar da taxa nominal menor', () => {
    expect(c.vencedor.resultado.investimento.id).toBe('lca')
    expect(c.itens[0]!.vencedor).toBe(true)
    expect(c.itens[1]!.vencedor).toBe(false)
  })

  it('ordena por rendimento líquido, do maior para o menor', () => {
    const liquidos = c.itens.map((i) => i.resultado.rendimentoLiquido)
    expect(liquidos[0]!.gt(liquidos[1]!)).toBe(true)
  })

  it('mede a diferença em reais contra o vencedor', () => {
    expect(c.itens[0]!.diferencaParaVencedor.isZero()).toBe(true)
    expect(c.itens[1]!.diferencaParaVencedor.isNegative()).toBe(true)
  })

  it('põe isento e tributado na mesma régua com o % do CDI acumulado', () => {
    const lca = c.itens.find((i) => i.resultado.investimento.id === 'lca')!
    const cdb = c.itens.find((i) => i.resultado.investimento.id === 'cdb')!

    // ATENÇÃO: a LCA é contratada a 95% do CDI mas aparece como 94,5% — e isso está
    // CERTO. Ver o teste de convexidade abaixo. Não "corrija" para 95,0.
    expect(lca.percentualCdiEquivalente!.times(100).toDecimalPlaces(4).toString()).toBe('94.5079')
    // O CDB de 110%, depois do IR de 15%, entrega 94,4788% — quase o mesmo.
    expect(cdb.percentualCdiEquivalente!.times(100).toDecimalPlaces(4).toString()).toBe('94.4788')
    expect(lca.percentualCdiEquivalente!.gt(cdb.percentualCdiEquivalente!)).toBe(true)
  })

  it('CDB 110% e LCA 95% são um empate técnico: 65 centavos em R$ 10.000', () => {
    // O achado mais útil do caso canônico. Todo mundo debate "CDB 110% ou LCA 95%?"
    // e, com CDI a 10,65% em 2 anos, a resposta é: tanto faz.
    //   LCA: R$ 12.110,89 líquidos (sem IR)
    //   CDB: R$ 12.110,24 líquidos (bruto R$ 12.482,63 − IR R$ 372,39)
    const lca = c.itens.find((i) => i.resultado.investimento.id === 'lca')!.resultado
    const cdb = c.itens.find((i) => i.resultado.investimento.id === 'cdb')!.resultado

    expect(lca.valorLiquido.toString()).toBe('12110.89')
    expect(cdb.valorLiquido.toString()).toBe('12110.24')
    expect(cdb.valorBruto.toString()).toBe('12482.63')
    expect(cdb.custos.ir.toString()).toBe('372.39')

    // A LCA ganha por R$ 0,65 — 0,0065% do capital. É ruído, não decisão.
    expect(lca.valorLiquido.minus(cdb.valorLiquido).toString()).toBe('0.65')
    expect(c.empateTecnico).toBe(true)

    // O gross-up explica: 95%/0,85 = 111,76%, e o CDB paga 110%. A LCA ganha, mas
    // por 1,76 p.p. de taxa — que em 2 anos vira menos de um real.
    expect(grossUp(D('0.95'), D('0.15')).gt(D('1.10'))).toBe(true)
  })

  it('a razão acumulada fica ABAIXO do % contratado, e a distância cresce com o prazo', () => {
    // Fato pouco conhecido e contraintuitivo: um papel a 95% do CDI só entrega 95%
    // do CDI ACUMULADO no primeiro dia. Depois entrega menos, porque a capitalização
    // é convexa — os 95% incidem sobre a taxa DIÁRIA, e a taxa cheia do CDI capitaliza
    // mais agressivamente. Verificado por ln/exp:
    //     1 du -> 95,000%   |  252 du -> 94,757%
    //   502 du -> 94,508%   | 2520 du -> 92,250%
    //
    // Por isso o rótulo na UI precisa ser "% do CDI acumulado no período", nunca
    // "% do CDI" — senão o usuário digita 95 e lê 94,5, e acha que é bug.
    const razaoEm = (dias: number) => {
      const venc = addDays(APLICACAO, dias)
      const cc = comparar([{ ...LCA_95, dataVencimento: venc }], { market })
      return cc.itens[0]!.percentualCdiEquivalente!
    }
    const umAno = razaoEm(365)
    const doisAnos = razaoEm(731)
    const dezAnos = razaoEm(3653)

    expect(umAno.lt(D('0.95'))).toBe(true)
    expect(doisAnos.lt(umAno)).toBe(true) // a distorção cresce com o prazo
    expect(dezAnos.lt(doisAnos)).toBe(true)
    expect(dezAnos.times(100).toDecimalPlaces(1).toString()).toBe('92.3')
  })

  it('o veredito admite o empate em vez de vender um vencedor por centavos', () => {
    // Dizer "a LCA rende mais" por R$ 0,65 é tecnicamente verdade e praticamente
    // enganoso: faz o usuário decidir pelo número errado.
    expect(c.veredito).toContain('empatam na prática')
    expect(c.veredito).toContain('R$ 0,65')
    expect(c.veredito).toContain('liquidez')
    expect(c.veredito).not.toContain('rende mais')
  })

  it('quando a diferença é real, o veredito explica o porquê', () => {
    // LCA de 95% contra um CDB de 100%: aí a isenção decide de verdade.
    const cc = comparar(
      [{ ...CDB_110, indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('1.00') } }, LCA_95],
      { market },
    )
    expect(cc.empateTecnico).toBe(false)
    expect(cc.veredito).toContain('LCA de 95% do CDI rende mais')
    expect(cc.veredito).toContain('isento de IR')
    expect(cc.veredito).toContain('R$')
    // Exibe a equivalência EXATA (110%), não o gross-up analítico (111,8%).
    expect(cc.veredito).toContain('110% do CDI')
    expect(cc.veredito).not.toContain('111,8')
  })
})

describe('equivalência exata: por que o gross-up analítico engana', () => {
  // Achado que só apareceu ao rodar o app com o CDI real. A fórmula i/(1−t) assume
  // imposto sobre a TAXA, mas o IR incide sobre o GANHO ACUMULADO, só no resgate —
  // o tributado ganha um diferimento que cresce com a taxa e com o prazo.
  const equivalenciaCom = (cdi: string) =>
    comparar([CDB_110, LCA_95], { market: marketDataConstante({ cdi: D(cdi) }) }).equivalenciaExata!

  it('o gross-up analítico é constante, mas o equilíbrio real cai com o CDI', () => {
    const grossUpAnalitico = grossUp(D('0.95'), D('0.15')) // 111,76%, sempre
    expect(grossUpAnalitico.times(100).toDecimalPlaces(2).toString()).toBe('111.76')

    const seis = equivalenciaCom('0.06')
    const dez = equivalenciaCom('0.1065')
    const quatorze = equivalenciaCom('0.1415')

    // Todos ABAIXO do gross-up, e decrescentes.
    expect(seis.lt(grossUpAnalitico)).toBe(true)
    expect(dez.lt(seis)).toBe(true)
    expect(quatorze.lt(dez)).toBe(true)

    expect(seis.times(100).toDecimalPlaces(2).toString()).toBe('110.73')
    expect(dez.times(100).toDecimalPlaces(2).toString()).toBe('110.03')
    expect(quatorze.times(100).toDecimalPlaces(2).toString()).toBe('109.55')
  })

  it('com o CDI a 14,15%, o CDB de 110% GANHA da LCA de 95%', () => {
    // O gross-up diria que a LCA ganha (110 < 111,76) — e faria o usuário recusar o
    // melhor negócio. Este teste trava o comportamento correto.
    const c = comparar([CDB_110, LCA_95], { market: marketDataConstante({ cdi: D('0.1415') }) })
    expect(c.vencedor.resultado.investimento.id).toBe('cdb')
    expect(c.equivalenciaExata!.lt(D('1.10'))).toBe(true) // bastavam <110% para empatar
    // O veredito explica o contraintuitivo em vez de só anunciar o vencedor:
    // "Mesmo pagando 15% de IR, ele ganha: bastavam 109,6% do CDI para empatar,
    //  e ele paga 110%. O imposto só incide no resgate, então o valor cheio rendeu
    //  o prazo inteiro."
    expect(c.veredito).toContain('Mesmo pagando 15% de IR, ele ganha')
    expect(c.veredito).toContain('bastavam 109,6% do CDI para empatar')
    expect(c.veredito).toContain('O imposto só incide no resgate')
  })

  it('com o CDI a 10,65%, a LCA volta a ganhar — o ponto de virada existe', () => {
    const c = comparar([CDB_110, LCA_95], { market: marketDataConstante({ cdi: D('0.1065') }) })
    expect(c.vencedor.resultado.investimento.id).toBe('lca')
    expect(c.equivalenciaExata!.gt(D('1.10'))).toBe(true) // precisaria de >110% para empatar
  })

  it('a equivalência exata realmente empata: simular com ela iguala o líquido', () => {
    const c = comparar([CDB_110, LCA_95], { market })
    const p = c.equivalenciaExata!
    const empatado = comparar(
      [{ ...CDB_110, indexador: { tipo: 'PERCENTUAL_CDI', percentual: p } }, LCA_95],
      { market },
    )
    const [a, b] = [empatado.itens[0]!.resultado, empatado.itens[1]!.resultado]
    // Diferença abaixo de um centavo: é a definição de empate.
    expect(a.rendimentoLiquido.minus(b.rendimentoLiquido).abs().lt(D('0.01'))).toBe(true)
  })

  it('não devolve equivalência quando não há par isento × tributado', () => {
    expect(comparar([CDB_110], { market }).equivalenciaExata).toBeUndefined()
    expect(
      comparar([LCA_95, { ...LCA_95, id: 'lci', classe: 'LCI' }], { market }).equivalenciaExata,
    ).toBeUndefined()
  })
})

describe('comparador: mecânica', () => {
  it('compara um único investimento sem quebrar', () => {
    const c = comparar([CDB_110], { market })
    expect(c.itens).toHaveLength(1)
    expect(c.vencedor.resultado.investimento.id).toBe('cdb')
    expect(c.veredito).toContain('rende')
  })

  it('recusa lista vazia', () => {
    expect(() => comparar([], { market })).toThrow(RangeError)
  })

  it('compara quatro papéis de classes diferentes', () => {
    const c = comparar(
      [
        CDB_110,
        LCA_95,
        { ...CDB_110, id: 'pre', apelido: 'CDB prefixado', indexador: { tipo: 'PREFIXADO', taxaAA: D('0.13') } },
        { ...LCA_95, id: 'lci', apelido: 'LCI', classe: 'LCI', indexador: { tipo: 'PERCENTUAL_CDI', percentual: D('0.92') } },
      ],
      { market },
    )
    expect(c.itens).toHaveLength(4)
    // Ordenação total decrescente.
    for (let i = 1; i < c.itens.length; i++) {
      expect(c.itens[i - 1]!.resultado.rendimentoLiquido.gte(c.itens[i]!.resultado.rendimentoLiquido)).toBe(true)
    }
    expect(c.itens.filter((i) => i.vencedor)).toHaveLength(1)
  })

  it('em prazo curto o IOF entra na conta e o comparador continua honesto', () => {
    // Aqui o gross-up analítico erraria: há IOF. O comparador simula de verdade.
    const curto = { dataVencimento: addDays(APLICACAO, 20) }
    const c = comparar([{ ...CDB_110, ...curto }, { ...LCA_95, ...curto }], { market })
    expect(c.vencedor.resultado.investimento.id).toBe('lca')
    const cdb = c.itens.find((i) => i.resultado.investimento.id === 'cdb')!
    expect(cdb.resultado.custos.iof.gt(D(0))).toBe(true)
  })

  it('o vencedor é sempre quem tem o maior líquido, qualquer que seja a taxa', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 80, max: 130 }).map((n) => D(n).div(100)),
        fc.integer({ min: 80, max: 130 }).map((n) => D(n).div(100)),
        fc.integer({ min: 31, max: 1500 }),
        (pCdb, pLca, dias) => {
          const venc = addDays(APLICACAO, dias)
          const c = comparar(
            [
              { ...CDB_110, dataVencimento: venc, indexador: { tipo: 'PERCENTUAL_CDI', percentual: pCdb } },
              { ...LCA_95, dataVencimento: venc, indexador: { tipo: 'PERCENTUAL_CDI', percentual: pLca } },
            ],
            { market },
          )
          const max = c.itens.reduce((a, b) =>
            a.resultado.rendimentoLiquido.gte(b.resultado.rendimentoLiquido) ? a : b,
          )
          expect(c.vencedor.resultado.rendimentoLiquido.equals(max.resultado.rendimentoLiquido)).toBe(true)
        },
      ),
      { numRuns: 25 },
    )
  })
})

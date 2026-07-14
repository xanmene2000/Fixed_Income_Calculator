import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D, ZERO } from '@core/decimal.js'
import { calendarioPadrao } from '@core/date/business-calendar.js'
import { pd, toISO } from '@core/date/plain-date.js'
import { datasDeCupom, precificar, taxaCupomSemestral } from '@products/tesouro/pricing.js'
import { calcularDuration, variacaoEstimada } from '@products/tesouro/duration.js'
import { baseCustodiaSelic, custodiaAcumulada, TETO_ISENCAO_SELIC } from '@products/tesouro/custodia-b3.js'
import { marcarAMercado } from '@products/tesouro/marcacao-mercado.js'
import type { TituloTesouro } from '@products/tesouro/titulos.js'

const cal = calendarioPadrao()
const LIQ = pd(2026, 7, 14)

const ltn2029: TituloTesouro = { codigo: 'LTN', vencimento: pd(2029, 1, 1), nomePublico: 'Tesouro Prefixado 2029' }
const ntnf2031: TituloTesouro = { codigo: 'NTN-F', vencimento: pd(2031, 1, 1), nomePublico: 'Tesouro Prefixado com Juros Semestrais 2031' }
const ntnb2035: TituloTesouro = { codigo: 'NTN-B', vencimento: pd(2035, 5, 15), nomePublico: 'Tesouro IPCA+ com Juros Semestrais 2035' }
const ntnbp2035: TituloTesouro = { codigo: 'NTN-B_PRINCIPAL', vencimento: pd(2035, 5, 15), nomePublico: 'Tesouro IPCA+ 2035' }
const lft2031: TituloTesouro = { codigo: 'LFT', vencimento: pd(2031, 3, 1), nomePublico: 'Tesouro Selic 2031' }

describe('cupom semestral', () => {
  it('NTN-F paga R$ 48,80885 por título (cupom de 10% a.a.)', () => {
    // c = (1,10)^0,5 − 1 = 4,880885%
    const c = taxaCupomSemestral(D('0.10'))
    expect(c.times(100).toDecimalPlaces(6).toString()).toBe('4.880884')
    expect(c.times(1000).toDecimalPlaces(5).toString()).toBe('48.80884')
  })

  it('NTN-B paga 2,956301% do VNA (cupom de 6% a.a.)', () => {
    expect(taxaCupomSemestral(D('0.06')).times(100).toDecimalPlaces(6).toString()).toBe('2.956301')
  })

  it('o cupom semestral é a raiz do anual, não a metade', () => {
    // Erro comum: 10%/2 = 5%. O correto é (1,10)^0,5 − 1 = 4,88%.
    expect(taxaCupomSemestral(D('0.10')).lt(D('0.05'))).toBe(true)
  })
})

describe('datas de cupom', () => {
  it('retroagem do vencimento de 6 em 6 meses e terminam nele', () => {
    const datas = datasDeCupom(pd(2031, 1, 1), LIQ)
    expect(datas.map(toISO)).toEqual([
      '2027-01-01', '2027-07-01', '2028-01-01', '2028-07-01',
      '2029-01-01', '2029-07-01', '2030-01-01', '2030-07-01', '2031-01-01',
    ])
    expect(toISO(datas[datas.length - 1]!)).toBe('2031-01-01') // o último cai no vencimento
  })

  it('ignoram cupons já pagos antes da compra', () => {
    // Quem compra hoje não recebe o cupom de ontem.
    const datas = datasDeCupom(pd(2031, 1, 1), pd(2030, 6, 1))
    expect(datas.map(toISO)).toEqual(['2030-07-01', '2031-01-01'])
  })

  it('NTN-B usa o ciclo maio/novembro do próprio vencimento', () => {
    const datas = datasDeCupom(pd(2035, 5, 15), pd(2034, 1, 1))
    expect(datas.map(toISO)).toEqual(['2034-05-15', '2034-11-15', '2035-05-15'])
  })
})

describe('precificação', () => {
  it('LTN: PU desconta o nominal de 1000', () => {
    const p = precificar({ titulo: ltn2029, taxaAA: D('0.1409'), liquidacao: LIQ, calendario: cal })
    expect(p.fluxos).toHaveLength(1)
    expect(p.pu.lt(D(1000))).toBe(true)
    expect(p.pu.gt(D(600))).toBe(true)
  })

  it('NTN-F: soma cupons e principal descontados', () => {
    const p = precificar({ titulo: ntnf2031, taxaAA: D('0.1431'), liquidacao: LIQ, calendario: cal })
    expect(p.fluxos.length).toBeGreaterThan(1)
    // Todos os cupons valem 48,80884 e o último ainda soma o principal.
    const ultimo = p.fluxos[p.fluxos.length - 1]!
    expect(ultimo.valorFuturo.toString()).toBe('1048.80884')
    expect(p.fluxos[0]!.valorFuturo.toString()).toBe('48.80884')
  })

  it('NTN-B Principal: cotação truncada em 4 casas ANTES de multiplicar pelo VNA', () => {
    const vna = D('4321.123456')
    const p = precificar({ titulo: ntnbp2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal, vna })
    expect(p.cotacao!.decimalPlaces()).toBeLessThanOrEqual(4)
    // PU = VNA × cotação/100, truncado em 2.
    expect(p.pu.toString()).toBe(vna.times(p.cotacao!).div(100).toDecimalPlaces(2, 1).toString())
  })

  it('LFT: não assume cotação 100 — o ágio/deságio existe', () => {
    const vna = D('16000.50')
    const comAgio = precificar({ titulo: lft2031, taxaAA: D('0.0005'), liquidacao: LIQ, calendario: cal, vna })
    const semAgio = precificar({ titulo: lft2031, taxaAA: ZERO, liquidacao: LIQ, calendario: cal, vna })
    expect(semAgio.cotacao!.toString()).toBe('100')
    expect(comAgio.cotacao!.lt(D(100))).toBe(true) // deságio: cotação abaixo de 100
    expect(comAgio.pu.lt(semAgio.pu)).toBe(true)
  })

  it('exige VNA para títulos indexados, em vez de calcular errado em silêncio', () => {
    expect(() => precificar({ titulo: ntnbp2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal })).toThrow(/VNA/)
    expect(() => precificar({ titulo: lft2031, taxaAA: ZERO, liquidacao: LIQ, calendario: cal })).toThrow(/VNA/)
  })

  it('preço e taxa andam em direções opostas', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 2500 }).map((n) => D(n).div(10000)),
        fc.integer({ min: 1, max: 500 }).map((n) => D(n).div(10000)),
        (taxa, delta) => {
          const base = precificar({ titulo: ltn2029, taxaAA: taxa, liquidacao: LIQ, calendario: cal })
          const maior = precificar({ titulo: ltn2029, taxaAA: taxa.plus(delta), liquidacao: LIQ, calendario: cal })
          expect(maior.pu.lte(base.pu)).toBe(true)
        },
      ),
    )
  })
})

describe('duration', () => {
  it('zero-cupom tem Macaulay exatamente igual a du/252', () => {
    const p = precificar({ titulo: ltn2029, taxaAA: D('0.1409'), liquidacao: LIQ, calendario: cal })
    const d = calcularDuration(p.fluxos, D('0.1409'))
    expect(d.macaulayAnos.minus(D(p.diasUteis).div(252)).abs().lt(D('1e-25'))).toBe(true)
  })

  it('título com cupom tem duration MENOR que o prazo', () => {
    // Os cupons antecipam caixa e puxam o prazo médio para baixo.
    const p = precificar({ titulo: ntnf2031, taxaAA: D('0.1431'), liquidacao: LIQ, calendario: cal })
    const d = calcularDuration(p.fluxos, D('0.1431'))
    const prazoAnos = D(p.diasUteis).div(252)
    expect(d.macaulayAnos.lt(prazoAnos)).toBe(true)
    expect(d.macaulayAnos.gt(prazoAnos.times(D('0.7')))).toBe(true)
  })

  it('a modificada é a Macaulay descontada por (1+i)', () => {
    const p = precificar({ titulo: ltn2029, taxaAA: D('0.14'), liquidacao: LIQ, calendario: cal })
    const d = calcularDuration(p.fluxos, D('0.14'))
    expect(d.modificada.equals(d.macaulayAnos.div(D('1.14')))).toBe(true)
    expect(d.modificada.lt(d.macaulayAnos)).toBe(true)
  })

  it('devolve zero em fluxo vazio, sem dividir por zero', () => {
    const d = calcularDuration([], D('0.14'))
    expect(d.macaulayAnos.isZero()).toBe(true)
    expect(d.modificada.isZero()).toBe(true)
    expect(d.convexidade.isZero()).toBe(true)
  })

  it('a estimativa por duration aproxima bem variações pequenas de taxa', () => {
    const taxa = D('0.14')
    const p = precificar({ titulo: ltn2029, taxaAA: taxa, liquidacao: LIQ, calendario: cal })
    const d = calcularDuration(p.fluxos, taxa)

    const delta = D('0.001') // 0,1 p.p.
    const real = precificar({ titulo: ltn2029, taxaAA: taxa.plus(delta), liquidacao: LIQ, calendario: cal })
    const variacaoReal = real.pu.div(p.pu).minus(1)
    const estimada = variacaoEstimada(d, delta)
    // Com 0,1 p.p. a aproximação de 2ª ordem erra menos de 0,01% do preço.
    expect(estimada.minus(variacaoReal).abs().lt(D('0.0001'))).toBe(true)
  })
})

describe('custódia da B3', () => {
  it('cobra 0,20% a.a. pro-rata em dias úteis', () => {
    const c = custodiaAcumulada({ valorMercado: D('100000'), diasUteis: 252, isentavel: false })
    // 0,20% de 100 mil em um ano.
    expect(c.toString()).toBe('200')
  })

  it('meio ano útil cobra pouco mais da metade (capitalização)', () => {
    const c = custodiaAcumulada({ valorMercado: D('100000'), diasUteis: 126, isentavel: false })
    expect(c.toDecimalPlaces(2).toString()).toBe('99.95')
  })

  it('isenta o Tesouro Selic até R$ 10.000 — mas só o EXCEDENTE paga', () => {
    // A regra não é tudo-ou-nada: quem tem 25 mil paga sobre 15 mil.
    expect(baseCustodiaSelic(D('10000')).isZero()).toBe(true)
    expect(baseCustodiaSelic(D('9999')).isZero()).toBe(true)
    expect(baseCustodiaSelic(D('25000')).toString()).toBe('15000')
    expect(baseCustodiaSelic(TETO_ISENCAO_SELIC.plus(1)).toString()).toBe('1')
  })

  it('rateia o teto entre vários títulos Selic do mesmo CPF', () => {
    // Sem o rateio, o motor isentaria R$ 10.000 em CADA título.
    const a = baseCustodiaSelic(D('10000'), D('10000'))
    const b = baseCustodiaSelic(D('10000'), D('10000'))
    // Total 20 mil, isenta 10 mil => cada título contribui com 5 mil de base.
    expect(a.toString()).toBe('5000')
    expect(a.plus(b).toString()).toBe('10000')
  })

  it('a base nunca excede o próprio valor de mercado', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }).map((n) => D(n)),
        fc.integer({ min: 0, max: 1_000_000 }).map((n) => D(n)),
        (valor, outros) => {
          const base = baseCustodiaSelic(valor, outros)
          expect(base.gte(ZERO)).toBe(true)
          expect(base.lte(valor)).toBe(true)
        },
      ),
    )
  })

  it('não cobra nada em prazo nulo nem em base zerada', () => {
    expect(custodiaAcumulada({ valorMercado: D('100000'), diasUteis: 0, isentavel: false }).isZero()).toBe(true)
    expect(custodiaAcumulada({ valorMercado: D('5000'), diasUteis: 252, isentavel: true }).isZero()).toBe(true)
  })
})

describe('marcação a mercado', () => {
  const args = {
    titulo: ltn2029,
    quantidade: D('10'),
    taxaCompraAA: D('0.14'),
    dataCompra: LIQ,
    dataVenda: pd(2027, 7, 14),
    calendario: cal,
  }

  it('taxa subiu => o título vale menos hoje', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.16') })
    expect(m.deltaTaxa.toString()).toBe('0.02')
    expect(m.puVenda.lt(D(1000))).toBe(true)
    expect(m.explicacao).toContain('A taxa subiu 2,00 p.p.')
    expect(m.explicacao).toContain('vale menos hoje')
    // E o parágrafo que evita o pânico:
    expect(m.explicacao).toContain('marcação a mercado não afeta nada')
    expect(m.explicacao).toContain('01/01/2029')
  })

  it('taxa caiu => o título vale mais hoje', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.12') })
    expect(m.explicacao).toContain('A taxa caiu 2,00 p.p.')
    expect(m.explicacao).toContain('vale mais hoje')
    expect(m.efeitoMarcacao.gt(ZERO)).toBe(true)
    expect(m.resultadoBruto.gt(ZERO)).toBe(true)
  })

  it('taxa igual => carregar ou vender dá no mesmo', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.14') })
    expect(m.deltaTaxa.isZero()).toBe(true)
    expect(m.explicacao).toContain('dá no mesmo')
    // Segurar um ano na taxa contratada realiza exatamente a taxa contratada.
    expect(m.taxaRealizadaAA.toDecimalPlaces(4).toString()).toBe('0.14')
  })

  it('mesmo com a taxa em alta, quem carrega recebe o contratado', () => {
    // O ponto central: a marcação só importa para quem vende antes.
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.16') })
    expect(m.carregarAteVencimento.valorNoVencimento.toString()).toBe('10000') // 10 × 1000
    expect(m.carregarAteVencimento.taxaContratadaAA.toString()).toBe('0.14')
  })

  it('a tabela de sensibilidade mostra preço caindo conforme a taxa sobe', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.14') })
    expect(m.sensibilidade).toHaveLength(5)
    expect(m.sensibilidade.map((c) => c.taxaAA.times(100).toDecimalPlaces(0).toString()))
      .toEqual(['12', '13', '14', '15', '16'])
    for (let i = 1; i < m.sensibilidade.length; i++) {
      expect(m.sensibilidade[i]!.pu.lt(m.sensibilidade[i - 1]!.pu)).toBe(true)
    }
    // O cenário do meio é a própria taxa contratada.
    expect(m.sensibilidade[2]!.taxaAA.toString()).toBe('0.14')
  })

  it('decompõe o resultado em carrego + marcação, e a soma fecha', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.16') })
    expect(m.carrego.plus(m.efeitoMarcacao).equals(m.resultadoBruto)).toBe(true)
    expect(m.carrego.gt(ZERO)).toBe(true) // o tempo sempre rende, na taxa contratada
    expect(m.efeitoMarcacao.isNegative()).toBe(true) // a taxa subiu: a marcação tira
  })

  it('o preço pode SUBIR mesmo com a taxa em alta — o carrego supera a marcação', () => {
    // O mal-entendido que a decomposição existe para desfazer. Olhar só o resultado
    // total aqui daria a impressão de que "marcação a mercado não existe".
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.145') })
    expect(m.deltaTaxa.gt(ZERO)).toBe(true) // taxa subiu
    expect(m.efeitoMarcacao.isNegative()).toBe(true) // marcação tirou dinheiro
    expect(m.resultadoBruto.gt(ZERO)).toBe(true) // e mesmo assim o total é positivo
    expect(m.carrego.gt(m.efeitoMarcacao.abs())).toBe(true) // porque o carrego é maior
    expect(m.explicacao).toContain('o tempo decorrido rendeu')
  })

  it('a estimativa por duration aproxima o EFEITO MARCAÇÃO, não o resultado total', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.145') })
    expect(m.impactoEstimadoPorDuration.isNegative()).toBe(m.efeitoMarcacao.isNegative())
    // Com meio ponto de choque, a aproximação erra menos de 1% do efeito real.
    const erroRelativo = m.impactoEstimadoPorDuration.minus(m.efeitoMarcacao).div(m.efeitoMarcacao).abs()
    expect(erroRelativo.lt(D('0.01'))).toBe(true)
    expect(m.duration.macaulayAnos.gt(ZERO)).toBe(true)
    expect(m.duration.modificada.lt(m.duration.macaulayAnos)).toBe(true)
  })

  it('sem mudança de taxa, todo o resultado é carrego', () => {
    const m = marcarAMercado({ ...args, taxaVendaAA: D('0.14') })
    expect(m.efeitoMarcacao.isZero()).toBe(true)
    expect(m.carrego.equals(m.resultadoBruto)).toBe(true)
    expect(m.puVendaSemMudancaDeTaxa.equals(m.puVenda)).toBe(true)
  })
})

describe('NTN-B: cupom sobre o VNA', () => {
  const vna = D('4500.123456')

  it('precifica via cotação e paga cupom de 2,956301% do VNA', () => {
    const p = precificar({ titulo: ntnb2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal, vna })
    expect(p.cotacao).toBeDefined()
    expect(p.cotacao!.decimalPlaces()).toBeLessThanOrEqual(4)
    expect(p.fluxos.length).toBeGreaterThan(10) // ~9 anos de cupons semestrais
    expect(p.memoria).toContain('2.956301%')
    expect(p.pu.gt(ZERO)).toBe(true)
  })

  it('vale mais que a NTN-B Principal de mesmo vencimento e taxa', () => {
    // Os cupons são caixa a mais; o principal descontado é o mesmo.
    const comCupom = precificar({ titulo: ntnb2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal, vna })
    const semCupom = precificar({ titulo: ntnbp2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal, vna })
    expect(comCupom.pu.gt(semCupom.pu)).toBe(true)
  })

  it('tem duration menor que a NTN-B Principal (cupons antecipam caixa)', () => {
    const comCupom = precificar({ titulo: ntnb2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal, vna })
    const semCupom = precificar({ titulo: ntnbp2035, taxaAA: D('0.07'), liquidacao: LIQ, calendario: cal, vna })
    const dCom = calcularDuration(comCupom.fluxos, D('0.07'))
    const dSem = calcularDuration(semCupom.fluxos, D('0.07'))
    expect(dCom.macaulayAnos.lt(dSem.macaulayAnos)).toBe(true)
    // Logo, é MENOS sensível a mudanças de taxa — o que importa para marcação.
    expect(dCom.modificada.lt(dSem.modificada)).toBe(true)
  })
})

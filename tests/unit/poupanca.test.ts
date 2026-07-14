import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D, ZERO } from '@core/decimal.js'
import { addDays, pd, toISO } from '@core/date/plain-date.js'
import { marketDataConstante } from '@market/market-data.js'
import {
  aniversarioPoupanca,
  rendimentoMensalPoupanca,
  simularPoupanca,
} from '@products/poupanca.js'

const selicAlta = marketDataConstante({ metaSelic: D('0.15'), tr: ZERO })
const selicBaixa = marketDataConstante({ metaSelic: D('0.08'), tr: ZERO })

describe('aniversário da poupança', () => {
  it('cai no mesmo dia do mês para depósitos até o dia 28', () => {
    expect(toISO(aniversarioPoupanca(pd(2026, 7, 14), 1))).toBe('2026-08-14')
    expect(toISO(aniversarioPoupanca(pd(2026, 7, 14), 12))).toBe('2027-07-14')
    expect(toISO(aniversarioPoupanca(pd(2026, 1, 28), 1))).toBe('2026-02-28')
  })

  it('depósito em 29, 30 ou 31 aniversaria no dia 1º — regra do BCB', () => {
    // Dois erros possíveis aqui, ambos caros:
    //  - grampear no último dia do mês (28/02) => ignora a regra do BCB
    //  - ancorar em 01/02 => primeiro período de 1 dia rendendo um mês de juros
    expect(toISO(aniversarioPoupanca(pd(2026, 1, 31), 1))).toBe('2026-03-01')
    expect(toISO(aniversarioPoupanca(pd(2026, 1, 30), 1))).toBe('2026-03-01')
    expect(toISO(aniversarioPoupanca(pd(2026, 1, 29), 1))).toBe('2026-03-01')
    expect(toISO(aniversarioPoupanca(pd(2026, 1, 31), 2))).toBe('2026-04-01')
    expect(toISO(aniversarioPoupanca(pd(2026, 3, 31), 1))).toBe('2026-05-01')
  })

  it('o primeiro período de um depósito em 29/30/31 fica entre 29 e 34 dias', () => {
    // Trava contra a regressão que o teste acima pegou: se o aniversário voltasse a
    // ancorar no mês seguinte, o depósito de 31/01 renderia um mês em 1 dia.
    //
    // O teto de 34 dias não é folga: é consequência da regra. Depósito em 29/12
    // aniversaria em 01/02 e espera 34 dias para receber um mês de juros — a regra
    // do dia 1º penaliza quem deposita no fim do mês. Ver a nota de ambiguidade em
    // src/products/poupanca.ts.
    fc.assert(
      fc.property(fc.integer({ min: 29, max: 31 }), fc.integer({ min: 1, max: 12 }), (dia, mes) => {
        const diasDoMes = new Date(Date.UTC(2026, mes, 0)).getUTCDate()
        if (dia > diasDoMes) return
        const dep = pd(2026, mes, dia)
        const primeiro = aniversarioPoupanca(dep, 1)
        const dias =
          (Date.UTC(primeiro.y, primeiro.m - 1, primeiro.d) - Date.UTC(dep.y, dep.m - 1, dep.d)) /
          86400000
        expect(dias, `${toISO(dep)} -> ${toISO(primeiro)}`).toBeGreaterThanOrEqual(29)
        expect(dias, `${toISO(dep)} -> ${toISO(primeiro)}`).toBeLessThanOrEqual(34)
        expect(primeiro.d).toBe(1)
      }),
    )
  })

  it('o pior caso da regra do dia 1º: 29/12 espera 34 dias pelo primeiro crédito', () => {
    expect(toISO(aniversarioPoupanca(pd(2026, 12, 29), 1))).toBe('2027-02-01')
    // E o melhor caso: 31/01 espera 29 dias.
    expect(toISO(aniversarioPoupanca(pd(2026, 1, 31), 1))).toBe('2026-03-01')
  })

  it('aniversários são sempre crescentes e ~mensais', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 28 }), fc.integer({ min: 1, max: 24 }), (dia, n) => {
        const dep = pd(2026, 3, dia)
        const a = aniversarioPoupanca(dep, n)
        const b = aniversarioPoupanca(dep, n + 1)
        expect(toISO(a) < toISO(b)).toBe(true)
      }),
    )
  })
})

describe('regra dos 8,5% da Selic', () => {
  it('Selic acima de 8,5% => 0,5% ao mês', () => {
    expect(rendimentoMensalPoupanca(D('0.15')).juros.toString()).toBe('0.005')
    expect(rendimentoMensalPoupanca(D('0.15')).regime).toBe('SELIC_ALTA')
    expect(rendimentoMensalPoupanca(D('0.0851')).regime).toBe('SELIC_ALTA')
  })

  it('Selic em 8,5% exatamente => regime BAIXO (a regra é "acima de")', () => {
    expect(rendimentoMensalPoupanca(D('0.085')).regime).toBe('SELIC_BAIXA')
  })

  it('Selic abaixo de 8,5% => 70% da Selic, mensalizada de forma composta', () => {
    const r = rendimentoMensalPoupanca(D('0.08'))
    expect(r.regime).toBe('SELIC_BAIXA')
    // 70% de 8% = 5,6% a.a.; mensalizado: (1,056)^(1/12) − 1 = 0,4551%
    expect(r.juros.times(100).toDecimalPlaces(4).toString()).toBe('0.4551')
    // E NÃO 5,6%/12 = 0,4667% — mensalizar é raiz, não divisão.
    expect(r.juros.lt(D('0.056').div(12))).toBe(true)
  })

  it('o rendimento salta ligeiramente na fronteira dos 8,5%', () => {
    // Em 8,5% exatos: 70% × 8,5% = 5,95% a.a., mensalizado = 0,4828% a.m.
    // Logo acima do limiar pula para 0,5% a.m. — um degrau de ~0,017 p.p. ao mês.
    // A regra não é contínua, e o motor não deve suavizá-la.
    const noLimiar = rendimentoMensalPoupanca(D('0.085')).juros
    const acima = rendimentoMensalPoupanca(D('0.0851')).juros
    expect(noLimiar.times(100).toDecimalPlaces(4).toString()).toBe('0.4828')
    expect(acima.toString()).toBe('0.005')
    expect(acima.gt(noLimiar)).toBe(true)
  })
})

describe('simulação da poupança', () => {
  it('12 meses com Selic alta rendem 6,17% (0,5% a.m. composto)', () => {
    const r = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2027, 7, 14),
      market: selicAlta,
    })
    expect(r.aniversarios).toHaveLength(12)
    expect(r.aniversarios.every((a) => a.regime === 'SELIC_ALTA')).toBe(true)

    // R$ 10.616,79 — e NÃO os R$ 10.616,78 de (1,005)^12 × 10.000 = 10.616,778.
    //
    // A diferença de 1 centavo é correta e proposital: a poupança credita juros EM
    // REAIS a cada aniversário, então o arredondamento acontece 12 vezes e compõe.
    // É a exceção legítima à regra "acumule fator, não reais" — que vale para papéis
    // de capitalização contínua (CDB, Tesouro), não para um produto de crédito mensal.
    expect(r.valorFinal.toString()).toBe('10616.79')
    expect(D('10000').times(D('1.005').pow(12)).toDecimalPlaces(2).toString()).toBe('10616.78')
  })

  it('SÓ rende no aniversário: resgatar um dia antes perde o mês inteiro', () => {
    // A característica que mais surpreende o poupador.
    const base = { valorAplicado: D('10000'), dataAplicacao: pd(2026, 7, 14), market: selicAlta }
    const noAniversario = simularPoupanca({ ...base, dataResgate: pd(2026, 8, 14) })
    const umDiaAntes = simularPoupanca({ ...base, dataResgate: pd(2026, 8, 13) })

    expect(noAniversario.aniversarios).toHaveLength(1)
    expect(noAniversario.rendimento.toString()).toBe('50') // 0,5% de 10 mil

    expect(umDiaAntes.aniversarios).toHaveLength(0)
    expect(umDiaAntes.rendimento.isZero()).toBe(true) // 30 dias, zero rendimento
    expect(umDiaAntes.diasPerdidos).toBe(30)
  })

  it('reporta os dias perdidos após o último aniversário', () => {
    const r = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2026, 9, 10), // 4 dias antes do 2º aniversário (14/09)
      market: selicAlta,
    })
    // Quase dois meses aplicado, mas só um aniversário completo: 27 dias jogados fora.
    expect(r.aniversarios).toHaveLength(1)
    expect(r.diasCorridos).toBe(58)
    expect(r.diasPerdidos).toBe(27)
    expect(r.rendimento.toString()).toBe('50') // rendeu como se fossem 31 dias
  })

  it('alterna de regime quando a Selic cruza os 8,5% no meio do caminho', () => {
    // Uma simulação longa não tem um regime só: a regra é reavaliada a cada aniversário.
    const cortaEm = pd(2027, 1, 14)
    const market = {
      ...selicAlta,
      metaSelicEm: (d: ReturnType<typeof pd>) => ({
        valor: toISO(d) < toISO(cortaEm) ? D('0.15') : D('0.08'),
        dataReferencia: d,
        procedencia: 'PROJETADO' as const,
      }),
    }
    const r = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2027, 7, 14),
      market,
    })
    const regimes = new Set(r.aniversarios.map((a) => a.regime))
    expect(regimes).toEqual(new Set(['SELIC_ALTA', 'SELIC_BAIXA']))
    // Aniversários de 14/08 a 14/12 pegam Selic alta (5); de 14/01 em diante, baixa (7).
    expect(r.aniversarios.filter((a) => a.regime === 'SELIC_ALTA')).toHaveLength(5)
    expect(r.aniversarios.filter((a) => a.regime === 'SELIC_BAIXA')).toHaveLength(7)
  })

  it('a TR entra multiplicando, junto com os juros', () => {
    const comTR = marketDataConstante({ metaSelic: D('0.15'), tr: D('0.001') })
    const r = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2026, 8, 14),
      market: comTR,
    })
    // 10000 × 1,001 × 1,005 = 10060,05
    expect(r.valorFinal.toString()).toBe('10060.05')
  })

  it('rende menos que a Selic alta — o motivo de existir o comparador', () => {
    const r = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2027, 7, 14),
      market: selicAlta,
    })
    // 6,17% a.a. contra uma Selic de 15%.
    expect(r.rentabilidadeAA365.times(100).toDecimalPlaces(2).toString()).toBe('6.17')
    expect(r.rentabilidadeAA365.lt(D('0.15'))).toBe(true)
  })

  it('produz memória de cálculo citando a regra aplicada', () => {
    const r = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2026, 8, 14),
      market: selicAlta,
    })
    expect(r.aniversarios[0]!.memoria).toContain('acima de 8,5% a.a.')

    const rb = simularPoupanca({
      valorAplicado: D('10000'),
      dataAplicacao: pd(2026, 7, 14),
      dataResgate: pd(2026, 8, 14),
      market: selicBaixa,
    })
    expect(rb.aniversarios[0]!.memoria).toContain('70% da Selic')
  })

  it('recusa resgate anterior ao depósito', () => {
    expect(() =>
      simularPoupanca({
        valorAplicado: D('10000'),
        dataAplicacao: pd(2026, 7, 14),
        dataResgate: pd(2026, 7, 13),
        market: selicAlta,
      }),
    ).toThrow(RangeError)
  })

  it('nunca perde capital e o saldo é monotônico', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 800 }), (dias) => {
        const r = simularPoupanca({
          valorAplicado: D('10000'),
          dataAplicacao: pd(2026, 7, 14),
          dataResgate: addDays(pd(2026, 7, 14), dias),
          market: selicAlta,
        })
        expect(r.valorFinal.gte(r.valorAplicado)).toBe(true)
        expect(r.diasPerdidos).toBeLessThan(32)
        for (let i = 1; i < r.aniversarios.length; i++) {
          expect(r.aniversarios[i]!.saldoDepois.gt(r.aniversarios[i - 1]!.saldoDepois)).toBe(true)
        }
      }),
    )
  })
})

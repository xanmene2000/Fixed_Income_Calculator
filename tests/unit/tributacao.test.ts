import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { D, ZERO } from '@core/decimal.js'
import { addDays, pd } from '@core/date/plain-date.js'
import { aliquotaIREfetiva, aliquotaPorPrazo, aplicarTributos } from '@tax/apply.js'
import { resolverRegra, vigenteEm, SemRegraFiscalError, RegraAmbiguaError } from '@tax/resolver.js'
import { REGISTRY } from '@tax/registry.js'
import { FAIXAS_REGRESSIVAS, IR_REGRESSIVO_RF } from '@tax/rules/ir-regressivo.js'
import { aliquotaIOF, TABELA_IOF_30D } from '@tax/rules/iof-30-dias.js'
import { COME_COTAS_RF } from '@tax/rules/come-cotas.js'
import type { ClasseProduto, ContextoFiscal, RegraIR, RegraTributaria } from '@tax/types.js'

const APLICACAO = pd(2026, 1, 5)
const ctx = (over: Partial<ContextoFiscal> = {}): ContextoFiscal => ({
  classe: 'CDB',
  titular: 'PF',
  dataAplicacao: APLICACAO,
  dataFatoGerador: addDays(APLICACAO, 730),
  ...over,
})
/** Contexto com prazo exato em dias corridos. */
const ctxPrazo = (dias: number, over: Partial<ContextoFiscal> = {}): ContextoFiscal =>
  ctx({ dataFatoGerador: addDays(APLICACAO, dias), ...over })

// ────────────────────────────────────────────────────────────────────────────────
// A TRAVA. Se um destes testes ficar vermelho, alguém "corrigiu" o motor com base
// numa regra que nunca entrou em vigor. Ver src/tax/rules/ir-regressivo.ts.
// ────────────────────────────────────────────────────────────────────────────────
describe('trava anti-MP 1.303/2025 (caducou em out/2025)', () => {
  it('NÃO existe alíquota única de 17,5% para CDB em 2026', () => {
    const regra = resolverRegra(ctx())
    expect(regra.ir.modo).toBe('REGRESSIVA')
    expect(regra.ir.modo === 'REGRESSIVA' && regra.ir.faixas).toHaveLength(4)
  })

  it('a tabela regressiva é exatamente 22,5 / 20 / 17,5 / 15', () => {
    expect(FAIXAS_REGRESSIVAS.map((f) => f.aliquota.toString())).toEqual([
      '0.225', '0.2', '0.175', '0.15',
    ])
    expect(FAIXAS_REGRESSIVAS.map((f) => f.ateDiasCorridos)).toEqual([180, 360, 720, null])
  })

  it('LCI, LCA, CRI e CRA seguem ISENTAS para PF em qualquer data de 2026', () => {
    const classes: ClasseProduto[] = ['LCI', 'LCA', 'CRI', 'CRA']
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 364 }), fc.constantFrom(...classes), (n, classe) => {
        const fg = addDays(pd(2026, 1, 1), n)
        const regra = resolverRegra(ctx({ classe, dataFatoGerador: fg, dataAplicacao: pd(2025, 6, 1) }))
        expect(regra.ir.modo).toBe('ISENTO')
        expect(regra.vigencia.fundamentoLegal).toContain('11.033/2004')
      }),
    )
  })

  it('debênture incentivada é isenta; debênture comum é tributada', () => {
    expect(resolverRegra(ctx({ classe: 'DEBENTURE', incentivado: true })).ir.modo).toBe('ISENTO')
    expect(resolverRegra(ctx({ classe: 'DEBENTURE', incentivado: false })).ir.modo).toBe('REGRESSIVA')
  })

  it('em 2026 nenhum produto tributado tem IR isento nem alíquota fixa', () => {
    const tributados: ClasseProduto[] = ['CDB', 'RDB', 'LC', 'TESOURO', 'FUNDO']
    for (const classe of tributados) {
      const regra = resolverRegra(ctx({ classe }))
      expect(regra.ir.modo, classe).toBe('REGRESSIVA')
    }
  })
})

describe('faixas do IR regressivo', () => {
  // As fronteiras são onde o erro de <= vs < muda o imposto.
  it.each([
    [1, '0.225'], [180, '0.225'],
    [181, '0.2'], [360, '0.2'],
    [361, '0.175'], [720, '0.175'],
    [721, '0.15'], [1800, '0.15'], [7300, '0.15'],
  ])('prazo de %i dias => alíquota %s', (dias, esperada) => {
    expect(aliquotaPorPrazo(IR_REGRESSIVO_RF.ir, dias).toString()).toBe(esperada)
  })

  it('é monotonicamente não-crescente no prazo', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 3000 }),
        fc.integer({ min: 1, max: 3000 }),
        (a, b) => {
          const [menor, maior] = a <= b ? [a, b] : [b, a]
          expect(
            aliquotaPorPrazo(IR_REGRESSIVO_RF.ir, menor).gte(aliquotaPorPrazo(IR_REGRESSIVO_RF.ir, maior)),
          ).toBe(true)
        },
      ),
    )
  })
})

describe('tabela de IOF dos 30 dias', () => {
  const OFICIAL = [96, 93, 90, 86, 83, 80, 76, 73, 70, 66,
                   63, 60, 56, 53, 50, 46, 43, 40, 36, 33,
                   30, 26, 23, 20, 16, 13, 10, 6, 3, 0]

  it('reproduz o Anexo I do Decreto 6.306/2007 dia a dia', () => {
    for (let dia = 1; dia <= 30; dia++) {
      expect(TABELA_IOF_30D[dia]!.times(100).toNumber(), `dia ${dia}`).toBe(OFICIAL[dia - 1])
    }
  })

  it('zera a partir do 30º dia e fora do intervalo', () => {
    expect(aliquotaIOF(30).isZero()).toBe(true)
    expect(aliquotaIOF(31).isZero()).toBe(true)
    expect(aliquotaIOF(365).isZero()).toBe(true)
    expect(aliquotaIOF(0).isZero()).toBe(true)
    expect(aliquotaIOF(-5).isZero()).toBe(true)
  })

  it('zera em dia fracionário, que não indexa a tabela (defensivo)', () => {
    // A tabela é indexada por inteiro; um não-inteiro não pode virar undefined solto.
    expect(aliquotaIOF(15.5).isZero()).toBe(true)
  })

  it('é estritamente decrescente entre o dia 1 e o 30', () => {
    for (let dia = 2; dia <= 30; dia++) {
      expect(aliquotaIOF(dia).lt(aliquotaIOF(dia - 1)), `dia ${dia}`).toBe(true)
    }
  })
})

describe('aplicação de tributos: a ordem IOF → IR', () => {
  it('cobra IR sobre o rendimento LÍQUIDO DE IOF, não sobre o bruto', () => {
    // 29 dias: IOF de 3%. Se o IR incidisse sobre o bruto, o imposto sairia maior.
    const r = aplicarTributos(D('1000'), ctxPrazo(29))
    expect(r.iof.toString()).toBe('30') // 1000 × 3%
    expect(r.baseIR.toString()).toBe('970') // 1000 − 30
    expect(r.ir.toString()).toBe('218.25') // 970 × 22,5%  (e NÃO 1000 × 22,5% = 225)
    expect(r.rendimentoLiquido.toString()).toBe('751.75')
    // A inversão custaria R$ 6,75 a mais de IR:
    expect(D('1000').times('0.225').minus(r.ir).toString()).toBe('6.75')
  })

  it('IOF incide sobre o rendimento, nunca sobre o principal', () => {
    // Resgate em D+1: 96% do RENDIMENTO. O capital continua intacto.
    const rendimento = D('10')
    const r = aplicarTributos(rendimento, ctxPrazo(1))
    expect(r.iof.toString()).toBe('9.6')
    expect(r.rendimentoLiquido.gt(ZERO)).toBe(true) // ainda sobra rendimento
    expect(r.iof.lte(rendimento)).toBe(true) // nunca excede o rendimento
  })

  it('isenta de IOF a partir de 30 dias', () => {
    const r = aplicarTributos(D('1000'), ctxPrazo(30))
    expect(r.iof.isZero()).toBe(true)
    expect(r.baseIR.toString()).toBe('1000')
    expect(r.ir.toString()).toBe('225') // 1000 × 22,5%
    expect(r.memoria.join(' ')).toContain('isento')
  })

  it('LCI não paga IR nem IOF, mesmo em prazo curto', () => {
    const r = aplicarTributos(D('1000'), ctxPrazo(29, { classe: 'LCI' }))
    expect(r.ir.isZero()).toBe(true)
    expect(r.iof.isZero()).toBe(true)
    expect(r.rendimentoLiquido.toString()).toBe('1000')
    expect(r.regrasAplicadas[0]!.fundamentoLegal).toBe('Lei 11.033/2004, art. 3º')
  })

  it('não cobra imposto sobre rendimento nulo ou negativo', () => {
    for (const bruto of [ZERO, D('-100')]) {
      const r = aplicarTributos(bruto, ctxPrazo(400))
      expect(r.ir.isZero()).toBe(true)
      expect(r.iof.isZero()).toBe(true)
      expect(r.rendimentoLiquido.toString()).toBe(bruto.toString())
    }
  })

  it('distingue alíquota nominal de efetiva quando há IOF', () => {
    const r = aplicarTributos(D('1000'), ctxPrazo(29))
    expect(r.aliquotaIRNominal.toString()).toBe('0.225')
    // Efetiva sobre o bruto é menor: o IR pegou uma base já reduzida pelo IOF.
    expect(aliquotaIREfetiva(r).toFixed(5)).toBe('0.21825')
  })

  it('a efetiva é zero quando não houve rendimento (sem divisão por zero)', () => {
    expect(aliquotaIREfetiva(aplicarTributos(ZERO, ctxPrazo(400))).isZero()).toBe(true)
    expect(aliquotaIREfetiva(aplicarTributos(D('-50'), ctxPrazo(400))).isZero()).toBe(true)
  })

  it('não cobra IOF se a tabela não cobrir o dia (defensivo contra registry malformado)', () => {
    const semDia5: RegraTributaria = {
      ...IR_REGRESSIVO_RF,
      iof: { modo: 'TABELA_30D', tabela: { 1: D('0.96') } }, // faltam os dias 2..29
    }
    const r = aplicarTributos(D('1000'), ctxPrazo(5), [semDia5])
    expect(r.iof.isZero()).toBe(true) // zero, nunca undefined vazando para a conta
    expect(r.ir.toString()).toBe('225')
  })

  it('produz memória de cálculo com a razão da faixa', () => {
    const r = aplicarTributos(D('2480.20'), ctxPrazo(730))
    expect(r.ir.toString()).toBe('372.03') // 2480.20 × 15%
    expect(r.memoria.join('\n')).toContain('acima de 720')
    expect(r.regrasAplicadas[0]!.descricao).toBe('IR de 15,0% — prazo de 730 dias, acima de 720')
  })
})

describe('resolver por vigência', () => {
  it('escolhe pela data do FATO GERADOR, não da aplicação', () => {
    const antiga: RegraTributaria = {
      ...IR_REGRESSIVO_RF,
      id: 'ANTIGA',
      vigencia: { de: pd(2000, 1, 1), ate: pd(2026, 1, 1), fundamentoLegal: 'antiga' },
      prioridade: 50,
    }
    const nova: RegraTributaria = {
      ...IR_REGRESSIVO_RF,
      id: 'NOVA',
      vigencia: { de: pd(2026, 1, 1), ate: null, fundamentoLegal: 'nova' },
      prioridade: 50,
    }
    const reg = [antiga, nova]
    // Aplicou em 2025, resgatou em 2026 => vale a lei do resgate.
    const r = resolverRegra(
      ctx({ dataAplicacao: pd(2025, 6, 1), dataFatoGerador: pd(2026, 6, 1) }),
      reg,
    )
    expect(r.id).toBe('NOVA')
  })

  it("ancoragem 'APLICACAO' preserva o estoque (direito adquirido), sem refatorar o motor", () => {
    // É exatamente o mecanismo que a MP 1.303 propunha. Não virou lei, mas o motor
    // já sabe representá-lo: basta uma entrada no registry.
    const grandfathered: RegraTributaria = {
      ...IR_REGRESSIVO_RF,
      id: 'ESTOQUE_ANTIGO',
      ancoragem: 'APLICACAO',
      vigencia: { de: pd(2000, 1, 1), ate: pd(2026, 1, 1), fundamentoLegal: 'estoque' },
      ir: { modo: 'ISENTO' },
      prioridade: 99,
    }
    const r = resolverRegra(
      ctx({ dataAplicacao: pd(2025, 6, 1), dataFatoGerador: pd(2030, 6, 1) }),
      [IR_REGRESSIVO_RF, grandfathered],
    )
    expect(r.id).toBe('ESTOQUE_ANTIGO')
    expect(r.ir.modo).toBe('ISENTO')
  })

  it('trata a vigência como [de, ate)', () => {
    const r: RegraTributaria = {
      ...IR_REGRESSIVO_RF,
      vigencia: { de: pd(2026, 1, 1), ate: pd(2027, 1, 1), fundamentoLegal: 'x' },
    }
    expect(vigenteEm(r, pd(2025, 12, 31))).toBe(false)
    expect(vigenteEm(r, pd(2026, 1, 1))).toBe(true) // inclusive
    expect(vigenteEm(r, pd(2026, 12, 31))).toBe(true)
    expect(vigenteEm(r, pd(2027, 1, 1))).toBe(false) // exclusive
  })

  it('lança quando não há regra em vez de inventar imposto', () => {
    expect(() => resolverRegra(ctx({ classe: 'LCI', titular: 'PJ' }), [ISENTO_SO_PF()])).toThrow(
      SemRegraFiscalError,
    )
  })

  it('lança em empate de prioridade em vez de deixar o array decidir', () => {
    const a: RegraTributaria = { ...IR_REGRESSIVO_RF, id: 'A', prioridade: 10 }
    const b: RegraTributaria = { ...IR_REGRESSIVO_RF, id: 'B', prioridade: 10 }
    expect(() => resolverRegra(ctx(), [a, b])).toThrow(RegraAmbiguaError)
  })

  it('fundos resolvem para a regra com come-cotas, não para o regressivo genérico', () => {
    const r = resolverRegra(ctx({ classe: 'FUNDO', prazoFundo: 'LONGO' }))
    expect(r.comeCotas).toBeDefined()
    expect(r.comeCotas?.meses).toEqual([5, 11])
    expect(r.comeCotas?.aliquotaLongo.toString()).toBe('0.15')
    expect(r.comeCotas?.aliquotaCurto.toString()).toBe('0.2')
  })

  it('o registry vigente não tem ambiguidade para nenhum caso real', () => {
    const classes: ClasseProduto[] = [
      'CDB', 'RDB', 'LC', 'LCI', 'LCA', 'POUPANCA', 'TESOURO', 'CRI', 'CRA', 'DEBENTURE', 'FUNDO',
    ]
    for (const classe of classes) {
      for (const incentivado of [true, false]) {
        // PF tem regra para tudo; a ausência de ambiguidade é o que importa aqui.
        expect(() => resolverRegra(ctx({ classe, incentivado })), `${classe}/${incentivado}`)
          .not.toThrow(RegraAmbiguaError)
      }
    }
  })
})

describe('modo FIXA: o mecanismo de uma lei futura', () => {
  // A MP 1.303 não virou lei, mas se um dia vier alíquota única, é assim que entra:
  // uma regra nova no registry. Nenhuma linha do motor muda. Testado para provar isso.
  const ALIQUOTA_UNICA: RegraTributaria = {
    ...IR_REGRESSIVO_RF,
    id: 'HIPOTETICA_ALIQUOTA_UNICA',
    vigencia: { de: pd(2030, 1, 1), ate: null, fundamentoLegal: 'Lei hipotética' },
    ir: { modo: 'FIXA', aliquota: D('0.175') },
    prioridade: 90,
  }
  /** A mesma regra, já vigente, para atravessar aplicarTributos. */
  const ALIQUOTA_UNICA_HOJE: RegraTributaria = {
    ...ALIQUOTA_UNICA,
    vigencia: { de: pd(2020, 1, 1), ate: null, fundamentoLegal: 'Lei hipotética' },
  }

  it('aplica alíquota única independentemente do prazo', () => {
    expect(aliquotaPorPrazo(ALIQUOTA_UNICA.ir, 10).toString()).toBe('0.175')
    expect(aliquotaPorPrazo(ALIQUOTA_UNICA.ir, 5000).toString()).toBe('0.175')
  })

  it('convive com a tabela regressiva, separadas pela vigência', () => {
    const reg = [IR_REGRESSIVO_RF, ALIQUOTA_UNICA]
    // Resgate em 2026: regressiva. Resgate em 2030: a nova regra.
    expect(resolverRegra(ctx({ dataFatoGerador: pd(2026, 6, 1) }), reg).ir.modo).toBe('REGRESSIVA')
    expect(resolverRegra(ctx({ dataFatoGerador: pd(2030, 6, 1) }), reg).ir.modo).toBe('FIXA')
  })

  it('isento devolve alíquota zero', () => {
    expect(aliquotaPorPrazo({ modo: 'ISENTO' }, 100).isZero()).toBe(true)
  })

  it('atravessa aplicarTributos e registra "alíquota fixa" na memória', () => {
    const r = aplicarTributos(D('1000'), ctxPrazo(100), [ALIQUOTA_UNICA_HOJE])
    expect(r.ir.toString()).toBe('175') // 1000 × 17,5%, sem olhar o prazo
    expect(r.memoria.join('\n')).toContain('alíquota fixa')
    expect(r.regrasAplicadas[0]!.descricao).toContain('17,5%')
  })

  it('cai na maior alíquota se a tabela vier sem faixa terminal (defensivo)', () => {
    // Registry malformado: nenhuma faixa com teto null. Em vez de devolver undefined,
    // o motor usa a última faixa — errar para mais é menos danoso que não tributar.
    const malformada: RegraIR = { modo: 'REGRESSIVA', faixas: [{ ateDiasCorridos: 10, aliquota: D('0.225') }] }
    expect(aliquotaPorPrazo(malformada, 9999).toString()).toBe('0.225')
    expect(aliquotaPorPrazo({ modo: 'REGRESSIVA', faixas: [] }, 100).isZero()).toBe(true)
  })
})

describe('come-cotas', () => {
  it('ocorre em maio e novembro, a 15% (longo) e 20% (curto)', () => {
    expect(COME_COTAS_RF.meses).toEqual([5, 11])
    expect(COME_COTAS_RF.aliquotaLongo.toString()).toBe('0.15')
    expect(COME_COTAS_RF.aliquotaCurto.toString()).toBe('0.2')
    // As alíquotas do come-cotas são o PISO da tabela regressiva de cada prazo.
    expect(COME_COTAS_RF.aliquotaLongo.equals(FAIXAS_REGRESSIVAS[3]!.aliquota)).toBe(true)
    expect(COME_COTAS_RF.aliquotaCurto.equals(FAIXAS_REGRESSIVAS[1]!.aliquota)).toBe(true)
  })
})

describe('propriedades da tributação', () => {
  const rendimento = fc.integer({ min: 1, max: 100_000_00 }).map((c) => D(c).div(100))
  const prazo = fc.integer({ min: 1, max: 3650 })

  it('o líquido nunca excede o bruto e nunca fica negativo', () => {
    fc.assert(
      fc.property(rendimento, prazo, (bruto, dias) => {
        const r = aplicarTributos(bruto, ctxPrazo(dias))
        expect(r.rendimentoLiquido.lte(bruto)).toBe(true)
        expect(r.rendimentoLiquido.gte(ZERO)).toBe(true)
        expect(r.iof.plus(r.ir).plus(r.rendimentoLiquido).equals(bruto)).toBe(true) // fecha a conta
      }),
    )
  })

  it('prazo >= 30 dias implica IOF zero; prazo < 30 implica IOF em (0, bruto]', () => {
    fc.assert(
      fc.property(rendimento, prazo, (bruto, dias) => {
        const r = aplicarTributos(bruto, ctxPrazo(dias))
        if (dias >= 30) expect(r.iof.isZero()).toBe(true)
        else {
          expect(r.iof.gt(ZERO)).toBe(true)
          expect(r.iof.lte(bruto)).toBe(true)
        }
      }),
    )
  })

  it('produto isento nunca paga IR nem IOF', () => {
    const isentos: ClasseProduto[] = ['LCI', 'LCA', 'CRI', 'CRA', 'POUPANCA']
    fc.assert(
      fc.property(rendimento, prazo, fc.constantFrom(...isentos), (bruto, dias, classe) => {
        const r = aplicarTributos(bruto, ctxPrazo(dias, { classe }))
        expect(r.ir.isZero()).toBe(true)
        expect(r.iof.isZero()).toBe(true)
        expect(r.rendimentoLiquido.equals(bruto)).toBe(true)
      }),
    )
  })

  it('esticar o prazo nunca aumenta o imposto total (a regressividade se mantém)', () => {
    fc.assert(
      fc.property(rendimento, prazo, prazo, (bruto, a, b) => {
        const [menor, maior] = a <= b ? [a, b] : [b, a]
        const rMenor = aplicarTributos(bruto, ctxPrazo(menor))
        const rMaior = aplicarTributos(bruto, ctxPrazo(maior))
        expect(rMaior.ir.plus(rMaior.iof).lte(rMenor.ir.plus(rMenor.iof))).toBe(true)
      }),
    )
  })

  it('toda regra do registry vigente cita um fundamento legal', () => {
    for (const r of REGISTRY) {
      expect(r.vigencia.fundamentoLegal.length, r.id).toBeGreaterThan(5)
      expect(r.vigencia.fundamentoLegal, r.id).toMatch(/Lei|Decreto|IN RFB/)
    }
  })
})

function ISENTO_SO_PF(): RegraTributaria {
  return {
    ...IR_REGRESSIVO_RF,
    id: 'SO_PF',
    aplicaSe: (c) => c.titular === 'PF',
  }
}

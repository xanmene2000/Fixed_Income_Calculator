import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { D, round, type Decimal } from '@core/decimal.js'
import { calendarioPadrao } from '@core/date/business-calendar.js'
import { addDays, pd, toISO, type PlainDate } from '@core/date/plain-date.js'
import { precificar } from '@products/tesouro/pricing.js'

/**
 * GOLDEN TEST contra o arquivo oficial "Preços e Taxas do Tesouro Direto".
 *
 * É o teste mais forte do projeto: os pares (data, título, taxa, PU) são do Tesouro
 * Nacional, não invenção nossa. Se o PU bate ao centavo em dezenas de vencimentos e
 * datas, então calendário, base 252, convenção de intervalo e arredondamento estão
 * todos corretos ao mesmo tempo — nenhum outro teste cobre tanto de uma vez.
 *
 * Fonte: tesourotransparente.gov.br, PrecoTaxaTesouroDireto.csv (recorte commitado
 * em tests/fixtures/ltn-oficial.csv).
 */

const cal = calendarioPadrao()

interface LinhaOficial {
  readonly vencimento: PlainDate
  readonly dataBase: PlainDate
  readonly taxaCompra: Decimal
  readonly puCompra: Decimal
}

const parseData = (s: string): PlainDate => {
  const [d, m, y] = s.split('/')
  return pd(Number(y), Number(m), Number(d))
}
const parseNum = (s: string): Decimal => D(s.replace('.', '').replace(',', '.'))

function carregarFixture(): LinhaOficial[] {
  const caminho = fileURLToPath(new URL('../fixtures/ltn-oficial.csv', import.meta.url))
  return readFileSync(caminho, 'utf8')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((linha) => {
      const c = linha.split(';')
      return {
        vencimento: parseData(c[1]!),
        dataBase: parseData(c[2]!),
        taxaCompra: parseNum(c[3]!).div(100), // o CSV traz percentual; o motor usa fração
        puCompra: parseNum(c[5]!),
      }
    })
}

const LINHAS = carregarFixture()

const titulo = (vencimento: PlainDate) =>
  ({ codigo: 'LTN', vencimento, nomePublico: 'Tesouro Prefixado' }) as const

/**
 * Liquidação em D+1: o preço publicado para uma data-base é o preço de quem compra
 * naquele dia e liquida no dia útil seguinte. Descoberto a partir dos dados oficiais,
 * não assumido — ver o teste de convenção abaixo.
 */
export const liquidacaoDe = (dataBase: PlainDate): PlainDate =>
  cal.proximoDiaUtil(addDays(dataBase, 1))

const puCom = (l: LinhaOficial, inicio: PlainDate) =>
  precificar({ titulo: titulo(l.vencimento), taxaAA: l.taxaCompra, liquidacao: inicio, calendario: cal }).pu

describe('convenção de dias úteis do Tesouro (determinada pelos dados, não assumida)', () => {
  // Havia duas hipóteses plausíveis para o início da contagem. Em vez de escolher uma
  // e torcer, testamos ambas contra o preço oficial e deixamos os dados decidirem.
  const candidatas: Array<[string, (l: LinhaOficial) => PlainDate]> = [
    ['data-base', (l) => l.dataBase],
    ['liquidação em D+1', (l) => liquidacaoDe(l.dataBase)],
  ]

  // Tolerância de 1 centavo, e ela é DERIVADA, não chutada: o CSV publica a taxa com
  // 2 casas decimais, então o PU não é exatamente reconstruível a partir dela. Ver o
  // teste de ida-e-volta abaixo, que fecha essa folga sem tolerância nenhuma.
  const acertos = candidatas.map(([nome, inicioDe]) => ({
    nome,
    acertos: LINHAS.filter((l) => puCom(l, inicioDe(l)).minus(l.puCompra).abs().lte(D('0.01'))).length,
    total: LINHAS.length,
  }))

  it('a liquidação em D+1 reproduz o PU oficial; a data-base não reproduz nenhum', () => {
    // D+1 acerta 60/60 dentro de 1 centavo; a data-base acerta 0/60, errando por
    // exatamente 1 dia útil em todas (0,25 a 0,48 de PU). O preço publicado é o de
    // quem compra na data-base e liquida no dia útil seguinte.
    expect(acertos[1]!.acertos, JSON.stringify(acertos)).toBe(LINHAS.length)
    expect(acertos[0]!.acertos).toBe(0)
  })

  it('usar a data-base erra por exatamente um dia útil, sempre', () => {
    // Prova que o desvio é de convenção de contagem, não de fórmula: o du implícito
    // nos preços oficiais fica a menos de 0,03 de um inteiro.
    for (const l of LINHAS) {
      const duImplicito = D(1000).div(l.puCompra).ln().div(D(1).plus(l.taxaCompra).ln()).times(252)
      const duDataBase = cal.contarDiasUteis(l.dataBase, l.vencimento)
      expect(duImplicito.minus(Math.round(duImplicito.toNumber())).abs().lt(D('0.05'))).toBe(true)
      expect(duDataBase - Math.round(duImplicito.toNumber())).toBe(1)
      expect(cal.contarDiasUteis(liquidacaoDe(l.dataBase), l.vencimento)).toBe(
        Math.round(duImplicito.toNumber()),
      )
    }
  })
})

describe('PU do Tesouro Prefixado contra o arquivo oficial', () => {
  it(`bate ao centavo nas ${LINHAS.length} linhas da fixture`, () => {
    const erros: string[] = []
    for (const l of LINHAS) {
      const calculado = puCom(l, liquidacaoDe(l.dataBase))
      // 1 centavo é o limite imposto pela taxa publicada com 2 casas — ver a
      // ida-e-volta abaixo, que verifica a igualdade exata pelo outro lado.
      if (calculado.minus(l.puCompra).abs().gt(D('0.01'))) {
        erros.push(
          `${toISO(l.dataBase)} venc ${toISO(l.vencimento)} @ ${l.taxaCompra.times(100)}%: ` +
            `calculado ${calculado} × oficial ${l.puCompra} (dif ${calculado.minus(l.puCompra)})`,
        )
      }
    }
    expect(erros.join('\n')).toBe('')
  })

  it('ida-e-volta EXATA: a taxa implícita no PU oficial arredonda para a publicada', () => {
    // Este é o teste sem folga. O CSV arredonda a taxa em 2 casas, então reconstruir o
    // PU a partir dela tem erro residual inevitável. Mas o caminho inverso é exato:
    // extrair a taxa do PU oficial e arredondá-la tem que devolver a taxa publicada.
    // Se calendário, base 252, convenção D+1 ou fórmula estivessem errados, isto quebra.
    //   Ex.: 2027 @ 13,71% -> taxa implícita 13,710556% -> arredonda para 13,71% ✓
    for (const l of LINHAS) {
      const du = cal.contarDiasUteis(liquidacaoDe(l.dataBase), l.vencimento)
      const taxaImplicita = D(1000).div(l.puCompra).pow(D(252).div(du)).minus(D(1))
      expect(
        round(taxaImplicita, 4).toString(),
        `${toISO(l.dataBase)} venc ${toISO(l.vencimento)}`,
      ).toBe(round(l.taxaCompra, 4).toString())
    }
  })

  it('confere um caso concreto de 13/07/2026, à mão', () => {
    // Tesouro Prefixado 2027, taxa de compra 13,71% a.a., PU oficial R$ 941,61.
    const linha = LINHAS.find(
      (l) => toISO(l.dataBase) === '2026-07-13' && toISO(l.vencimento) === '2027-01-01',
    )!
    expect(linha.taxaCompra.toString()).toBe('0.1371')
    expect(linha.puCompra.toString()).toBe('941.61')

    const p = precificar({
      titulo: titulo(linha.vencimento),
      taxaAA: linha.taxaCompra,
      liquidacao: liquidacaoDe(linha.dataBase), // 14/07/2026
      calendario: cal,
    })
    expect(p.pu.toString()).toBe('941.61')
    expect(p.diasUteis).toBe(118) // 1000/941,61 = (1,1371)^(118/252)
    // Zero-cupom: um único fluxo, no vencimento.
    expect(p.fluxos).toHaveLength(1)
    expect(p.fluxos[0]!.valorFuturo.toString()).toBe('1000')
    expect(p.memoria).toContain('/252')
  })

  it('cobre vencimentos e datas variados (não só um caso feliz)', () => {
    const vencimentos = new Set(LINHAS.map((l) => toISO(l.vencimento)))
    const datas = new Set(LINHAS.map((l) => toISO(l.dataBase)))
    expect(vencimentos.size).toBeGreaterThanOrEqual(5)
    expect(datas.size).toBeGreaterThanOrEqual(5)
    // Prazos curtos e longos: erro de calendário aparece mais nos longos, onde um
    // feriado a mais ou a menos desloca o preço em vários centavos.
    const dus = LINHAS.map((l) => cal.contarDiasUteis(liquidacaoDe(l.dataBase), l.vencimento))
    expect(Math.min(...dus)).toBeLessThan(200)
    expect(Math.max(...dus)).toBeGreaterThan(1000)
  })

  it('na mesma data, vencimento mais longo tem PU menor (dado oficial)', () => {
    // Sanidade econômica contra os próprios números do Tesouro. Comparar entre datas
    // diferentes não serviria: o du também muda, e os dois efeitos se misturam.
    const de13 = LINHAS.filter((l) => toISO(l.dataBase) === '2026-07-13').sort(
      (a, b) => cal.contarDiasUteis(a.dataBase, a.vencimento) - cal.contarDiasUteis(b.dataBase, b.vencimento),
    )
    expect(de13.length).toBeGreaterThanOrEqual(4)
    for (let i = 1; i < de13.length; i++) {
      expect(de13[i]!.puCompra.lt(de13[i - 1]!.puCompra)).toBe(true)
    }
    // 2027 vale R$ 941,61 e 2032 vale R$ 481,70: o desconto de 5 anos a ~14% a.a.
    expect(de13[0]!.puCompra.toString()).toBe('941.61')
    expect(de13[de13.length - 1]!.puCompra.toString()).toBe('481.7')
  })
})

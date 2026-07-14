import { brl, D, emReais, txtPct, ZERO, type Decimal } from '@core/decimal.js'
import { diasCorridos } from '@core/date/plain-date.js'
import { resolverRegra } from './resolver.js'
import { descreverFaixa } from './rules/ir-regressivo.js'
import type { ContextoFiscal, RegraAplicada, RegraIR, RegraTributaria } from './types.js'

export interface ResultadoTributacao {
  readonly rendimentoBruto: Decimal
  readonly iof: Decimal
  /** Rendimento após IOF. É sobre isto — e não sobre o bruto — que o IR incide. */
  readonly baseIR: Decimal
  readonly ir: Decimal
  readonly rendimentoLiquido: Decimal
  readonly aliquotaIRNominal: Decimal
  readonly aliquotaIOFNominal: Decimal
  readonly diasCorridos: number
  readonly regra: RegraTributaria
  readonly regrasAplicadas: readonly RegraAplicada[]
  /** Fórmula em texto, para a memória de cálculo que o usuário audita. */
  readonly memoria: readonly string[]
}

/** Alíquota da tabela regressiva para um prazo em dias corridos. */
export function aliquotaPorPrazo(ir: RegraIR, dias: number): Decimal {
  if (ir.modo === 'ISENTO') return ZERO
  if (ir.modo === 'FIXA') return ir.aliquota
  for (const faixa of ir.faixas) {
    if (faixa.ateDiasCorridos === null || dias <= faixa.ateDiasCorridos) return faixa.aliquota
  }
  // Inalcançável com um registry bem-formado (a última faixa tem teto null), mas
  // devolver a maior alíquota é o fallback conservador.
  return ir.faixas[ir.faixas.length - 1]?.aliquota ?? ZERO
}

/**
 * Aplica IOF e IR sobre um rendimento, nessa ordem.
 *
 * ESTE É O ÚNICO PONTO DE TRIBUTAÇÃO DO MOTOR. A ordem importa: o IOF incide sobre o
 * rendimento e o IR incide sobre o que sobra. Inverter aumenta o IR indevidamente,
 * e é por isso que não existe um `aplicarIR` exportado — não há como chamar fora de ordem.
 *
 * O IOF nunca corrói o principal: incide sobre o rendimento, então mesmo o resgate
 * em D+1 (96%) devolve mais do que foi aplicado.
 */
export function aplicarTributos(
  rendimentoBruto: Decimal,
  ctx: ContextoFiscal,
  registry?: readonly RegraTributaria[],
): ResultadoTributacao {
  const regra = registry ? resolverRegra(ctx, registry) : resolverRegra(ctx)
  const dias = diasCorridos(ctx.dataAplicacao, ctx.dataFatoGerador)
  const memoria: string[] = []
  const regrasAplicadas: RegraAplicada[] = []

  // --- IOF sobre o rendimento -------------------------------------------------
  let aliquotaIOF = ZERO
  let iof = ZERO
  if (regra.iof.modo === 'TABELA_30D' && rendimentoBruto.gt(ZERO)) {
    aliquotaIOF = dias >= 30 || dias < 1 ? ZERO : (regra.iof.tabela[dias] ?? ZERO)
    if (aliquotaIOF.gt(ZERO)) {
      iof = emReais(rendimentoBruto.times(aliquotaIOF))
      memoria.push(
        `IOF: ${brl(rendimentoBruto)} × ${txtPct(aliquotaIOF, 0)}% = ` +
          `${brl(iof)} (${dias} dias corridos, Decreto 6.306/2007)`,
      )
      regrasAplicadas.push({
        id: 'IOF_30D',
        fundamentoLegal: 'Decreto 6.306/2007, Anexo I',
        descricao: `IOF de ${txtPct(aliquotaIOF, 0)}% sobre o rendimento — resgate em ${dias} dias`,
      })
    } else if (dias >= 30) {
      memoria.push(`IOF: isento (resgate após 30 dias corridos)`)
    }
  }

  const baseIR = rendimentoBruto.minus(iof)

  // --- IR sobre o rendimento líquido de IOF -----------------------------------
  let aliquotaIR = ZERO
  let ir = ZERO
  if (regra.ir.modo === 'ISENTO') {
    memoria.push(`IR: isento — ${regra.vigencia.fundamentoLegal}`)
    regrasAplicadas.push({
      id: regra.id,
      fundamentoLegal: regra.vigencia.fundamentoLegal,
      descricao: 'Isento de Imposto de Renda',
    })
  } else if (baseIR.gt(ZERO)) {
    aliquotaIR = aliquotaPorPrazo(regra.ir, dias)
    ir = emReais(baseIR.times(aliquotaIR))
    const razao = regra.ir.modo === 'REGRESSIVA' ? descreverFaixa(dias) : 'alíquota fixa'
    memoria.push(`IR: ${brl(baseIR)} × ${txtPct(aliquotaIR)}% = ${brl(ir)} (${razao})`)
    regrasAplicadas.push({
      id: regra.id,
      fundamentoLegal: regra.vigencia.fundamentoLegal,
      descricao: `IR de ${txtPct(aliquotaIR)}% — ${razao}`,
    })
  }

  return {
    rendimentoBruto,
    iof,
    baseIR,
    ir,
    rendimentoLiquido: baseIR.minus(ir),
    aliquotaIRNominal: aliquotaIR,
    aliquotaIOFNominal: aliquotaIOF,
    diasCorridos: dias,
    regra,
    regrasAplicadas,
    memoria,
  }
}

/**
 * Alíquota efetiva de IR sobre o rendimento BRUTO.
 * Difere da nominal quando houve IOF, porque o IR incidiu sobre uma base menor.
 */
export function aliquotaIREfetiva(r: ResultadoTributacao): Decimal {
  if (r.rendimentoBruto.lte(ZERO)) return ZERO
  return r.ir.div(r.rendimentoBruto)
}

export { D }

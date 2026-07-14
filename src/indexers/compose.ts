import { potencia252, trunc, UM, type Decimal } from '@core/decimal.js'
import type { BusinessCalendar } from '@core/date/business-calendar.js'
import type { PlainDate } from '@core/date/plain-date.js'
import type { MarketData, Procedencia } from '@market/types.js'
import { fatorDI, fatorJurosCdiMaisSpread } from './fator-di.js'
import { fatorIPCAMaisSpread } from './fator-ipca.js'
import type { Indexador } from './types.js'

export interface FatorCalculado {
  readonly fator: Decimal
  readonly diasUteis: number
  /** PROJETADO se qualquer dia do período usou taxa estimada. */
  readonly procedencia: Procedencia
  readonly memoria: string
}

export interface ContextoFator {
  readonly indexador: Indexador
  readonly inicio: PlainDate
  readonly fim: PlainDate
  readonly calendario: BusinessCalendar
  readonly market: MarketData
}

/**
 * Fator de rendimento acumulado de um indexador no intervalo [inicio, fim).
 *
 * Devolve FATOR, não reais: o motor acumula em alta precisão e só converte para
 * moeda na materialização do evento. Arredondar o saldo dia a dia acumula erro de
 * dezenas de reais ao longo de dois anos.
 */
export function calcularFator(ctx: ContextoFator): FatorCalculado {
  const { indexador, inicio, fim, calendario, market } = ctx
  const du = calendario.contarDiasUteis(inicio, fim)

  if (du <= 0) {
    return { fator: UM, diasUteis: 0, procedencia: 'INFORMADO', memoria: 'Sem dias úteis no período' }
  }

  switch (indexador.tipo) {
    case 'PREFIXADO': {
      const fator = potencia252(UM.plus(indexador.taxaAA), du)
      return {
        fator,
        diasUteis: du,
        procedencia: 'INFORMADO', // taxa contratada: não depende de mercado
        memoria: `(1 + ${indexador.taxaAA.times(100).toDecimalPlaces(4)}%)^(${du}/252)`,
      }
    }

    case 'PERCENTUAL_CDI': {
      const { serie, procedencia } = serieCDI(ctx, inicio, fim)
      const fator = fatorDI(serie, indexador.percentual)
      return {
        fator,
        diasUteis: du,
        procedencia,
        memoria:
          `Π(1 + TDI_k × ${indexador.percentual.times(100).toDecimalPlaces(2)}%) ` +
          `sobre ${du} dias úteis (fórmula CETIP, TDI truncado em 8 casas)`,
      }
    }

    case 'CDI_MAIS': {
      const { serie, procedencia } = serieCDI(ctx, inicio, fim)
      const fator = fatorJurosCdiMaisSpread(serie, indexador.spreadAA)
      return {
        fator,
        diasUteis: du,
        procedencia,
        memoria:
          `FatorDI(100%) × (1 + ${indexador.spreadAA.times(100).toDecimalPlaces(4)}%)^(${du}/252) ` +
          `sobre ${du} dias úteis`,
      }
    }

    case 'SELIC_MAIS': {
      let acumulado = UM
      let projetado = false
      for (const dia of calendario.diasUteisEntre(inicio, fim)) {
        const c = market.selicOverEm(dia)
        if (c.procedencia === 'PROJETADO') projetado = true
        acumulado = trunc(acumulado.times(UM.plus(trunc(UM.plus(c.valor).pow(UM.div(252)).minus(UM), 8))), 16)
      }
      const fator = trunc(acumulado.times(potencia252(UM.plus(indexador.spreadAA), du)), 9)
      return {
        fator,
        diasUteis: du,
        procedencia: projetado ? 'PROJETADO' : 'BCB',
        memoria: `FatorSelic × (1 + ${indexador.spreadAA.times(100).toDecimalPlaces(4)}%)^(${du}/252)`,
      }
    }

    case 'IPCA_MAIS': {
      const f = fatorIPCAMaisSpread(market, calendario, inicio, fim, indexador.spreadAA)
      return { fator: f.fator, diasUteis: du, procedencia: f.procedencia, memoria: f.memoria }
    }

    case 'TR_MAIS': {
      // A TR é mensal e referenciada ao dia do depósito. Fora da poupança ela é
      // praticamente extinta (rende zero com Selic alta), e modelá-la a sério exige
      // o redutor R. Não vale inventar: quem precisa de TR hoje é a poupança, que
      // tem caminho próprio em products/poupanca.ts.
      throw new Error(
        'TR + spread não é suportado. Para poupança use a classe POUPANCA, ' +
          'que aplica a regra do aniversário mensal.',
      )
    }

    case 'POUPANCA':
      // A poupança não tem fator contínuo: rende por aniversário mensal, sem pro-rata.
      // Ver products/poupanca.ts.
      throw new Error(
        'Poupança não usa fator de indexador. Use simularPoupanca() de products/poupanca.ts.',
      )
  }
}

function serieCDI(
  ctx: ContextoFator,
  inicio: PlainDate,
  fim: PlainDate,
): { serie: Decimal[]; procedencia: Procedencia } {
  const serie: Decimal[] = []
  let projetado = false
  let observado = false
  for (const dia of ctx.calendario.diasUteisEntre(inicio, fim)) {
    const c = ctx.market.cdiEm(dia)
    if (c.procedencia === 'PROJETADO') projetado = true
    else observado = true
    serie.push(c.valor)
  }
  // Um único dia projetado já torna o resultado uma projeção. Não existe
  // "parcialmente certo" para quem está decidindo onde pôr o dinheiro.
  return { serie, procedencia: projetado ? 'PROJETADO' : observado ? 'BCB' : 'INFORMADO' }
}

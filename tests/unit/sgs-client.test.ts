import { describe, expect, it } from 'vitest'
import { D } from '@core/decimal.js'
import { toISO } from '@core/date/plain-date.js'
import { buscarSerieSGS, paraSerieObservada, SGSIndisponivelError } from '@market/providers/sgs-client.js'
import { SERIES_SGS } from '@market/types.js'

/** fetch falso que devolve um corpo fixo. */
const fetchFalso = (corpo: string, ok = true, status = 200): typeof fetch =>
  (async () =>
    ({
      ok,
      status,
      text: async () => corpo,
    }) as Response) as unknown as typeof fetch

describe('cliente SGS', () => {
  it('converte percentual em fração na borda', () => {
    // A API devolve "14.15" (% a.a.); do motor para dentro só circula fração.
    return buscarSerieSGS(4389, {
      fetchImpl: fetchFalso('[{"data":"13/07/2026","valor":"14.15"}]'),
    }).then((pontos) => {
      expect(pontos).toHaveLength(1)
      expect(pontos[0]!.valor.toString()).toBe('0.1415')
      expect(toISO(pontos[0]!.data)).toBe('2026-07-13')
    })
  })

  it('lê o dataFim da TR, que a série 226 traz e as outras não', async () => {
    const pontos = await buscarSerieSGS(226, {
      fetchImpl: fetchFalso('[{"data":"12/07/2026","dataFim":"12/08/2026","valor":"0.1713"}]'),
    })
    expect(toISO(pontos[0]!.dataFim!)).toBe('2026-08-12')
    expect(pontos[0]!.valor.toString()).toBe('0.001713')
  })

  it('detecta HTML com status 200 — a falha real da API do BCB', async () => {
    // A SGS responde página de erro com 200 quando está instável. Sem esta checagem,
    // o parse falharia com mensagem incompreensível ou geraria NaN num cálculo.
    await expect(
      buscarSerieSGS(4389, { fetchImpl: fetchFalso('<html><body>Erro</body></html>') }),
    ).rejects.toThrow(SGSIndisponivelError)
  })

  it('rejeita JSON válido com formato inesperado', async () => {
    await expect(
      buscarSerieSGS(4389, { fetchImpl: fetchFalso('{"erro":"indisponivel"}') }),
    ).rejects.toThrow(/não é uma lista/)
    await expect(
      buscarSerieSGS(4389, { fetchImpl: fetchFalso('[{"data":"13/07/2026"}]') }),
    ).rejects.toThrow(/fora do formato/)
    await expect(
      buscarSerieSGS(4389, { fetchImpl: fetchFalso('[{"data":"13/07/2026","valor":14.15}]') }),
    ).rejects.toThrow(/fora do formato/) // número onde a API manda string
  })

  it('trata erro HTTP e falha de rede como o mesmo caminho', async () => {
    // No browser são indistinguíveis: a SGS não manda CORS nas respostas de erro.
    await expect(
      buscarSerieSGS(4389, { fetchImpl: fetchFalso('', false, 503) }),
    ).rejects.toThrow(/HTTP 503/)

    const fetchQueFalha = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    await expect(buscarSerieSGS(4389, { fetchImpl: fetchQueFalha })).rejects.toThrow(
      SGSIndisponivelError,
    )
  })

  it('rejeita data fora do formato brasileiro', async () => {
    await expect(
      buscarSerieSGS(4389, { fetchImpl: fetchFalso('[{"data":"2026-07-13","valor":"14.15"}]') }),
    ).rejects.toThrow(SGSIndisponivelError)
  })

  it('monta a série observada indexada por ISO', async () => {
    const pontos = await buscarSerieSGS(4389, {
      fetchImpl: fetchFalso('[{"data":"13/07/2026","valor":"14.15"},{"data":"10/07/2026","valor":"14.10"}]'),
    })
    const serie = paraSerieObservada(pontos)
    expect(serie.get('2026-07-13')!.toString()).toBe('0.1415')
    expect(serie.get('2026-07-10')!.toString()).toBe('0.141')
  })
})

describe('escolha das séries do SGS', () => {
  it('usa as séries ANUALIZADAS, não as diárias', () => {
    // Verificado contra a API: para 13/07/2026,
    //   série 12   (CDI diário)        = "0.052531"
    //   série 4389 (CDI anual)         = "14.15"
    //   série 11   (Selic over diária) = "0.052531"
    //   série 1178 (Selic over anual)  = "14.15"
    // Tratar a diária como anual subestimaria o rendimento em ~270 vezes.
    expect(SERIES_SGS.CDI_AA).toBe(4389)
    expect(SERIES_SGS.SELIC_OVER_AA).toBe(1178)
    expect(SERIES_SGS.SELIC_OVER_AA).not.toBe(11)
  })

  it('distingue meta Selic de Selic over', () => {
    // A poupança usa a META (432); a LFT usa a OVER (1178). São séries diferentes.
    expect(SERIES_SGS.META_SELIC_AA).toBe(432)
    expect(SERIES_SGS.META_SELIC_AA).not.toBe(SERIES_SGS.SELIC_OVER_AA)
  })

  it('a taxa diária de 0,052531% ao dia equivale à anual de 14,15%', () => {
    // Prova numérica da armadilha: os dois números descrevem o MESMO dia.
    const diaria = D('0.00052531')
    const anualizada = diaria.plus(1).pow(252).minus(1)
    expect(anualizada.times(100).toDecimalPlaces(2).toString()).toBe('14.15')
  })
})

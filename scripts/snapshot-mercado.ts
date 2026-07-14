/**
 * Gera o snapshot de mercado embutido no build.
 *
 * Roda no `prebuild`, em Node — sem CORS e sem as instabilidades que o browser sofre.
 * O resultado é commitado, então o fallback do app não é "número chumbado de 2024":
 * é o dado do último deploy. Com rebuild agendado no CI, a degradação máxima vira
 * semanas em vez de anos.
 *
 * NÃO QUEBRA O BUILD se o BCB estiver fora: mantém o snapshot anterior e avisa. Um
 * deploy não deve depender da disponibilidade de uma API de terceiro.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buscarSerieSGS, type PontoSGS } from '../src/market/providers/sgs-client.js'
import { SERIES_SGS } from '../src/market/types.js'
import { toISO } from '../src/core/date/plain-date.js'

const DESTINO = fileURLToPath(new URL('../src/market/providers/snapshot.gerado.ts', import.meta.url))

interface EntradaSnapshot {
  readonly valor: string
  readonly dataReferencia: string
}

async function ultimoValor(serie: number, nome: string): Promise<EntradaSnapshot | null> {
  try {
    // Pede 2 e usa o mais recente: a série 432 (meta Selic) traz datas futuras, e a
    // ordem devolvida pela API não é garantida.
    const pontos = await buscarSerieSGS(serie, { ultimos: 2, timeoutMs: 8000 })
    if (pontos.length === 0) return null
    const maisRecente = pontos.reduce((a: PontoSGS, b: PontoSGS) =>
      toISO(a.data) >= toISO(b.data) ? a : b,
    )
    console.log(`  ${nome.padEnd(12)} ${maisRecente.valor.times(100).toString().padStart(9)}%  (${toISO(maisRecente.data)})`)
    return { valor: maisRecente.valor.toString(), dataReferencia: toISO(maisRecente.data) }
  } catch (e) {
    console.warn(`  ${nome.padEnd(12)} FALHOU: ${e instanceof Error ? e.message : e}`)
    return null
  }
}

function snapshotAnterior(): string | null {
  try {
    return readFileSync(DESTINO, 'utf8')
  } catch {
    return null
  }
}

async function main(): Promise<void> {
  console.log('Buscando séries do BCB para o snapshot...')

  const [cdi, selicOver, metaSelic, ipca, tr] = await Promise.all([
    ultimoValor(SERIES_SGS.CDI_AA, 'CDI'),
    ultimoValor(SERIES_SGS.SELIC_OVER_AA, 'Selic over'),
    ultimoValor(SERIES_SGS.META_SELIC_AA, 'Meta Selic'),
    ultimoValor(SERIES_SGS.IPCA_MENSAL, 'IPCA'),
    ultimoValor(SERIES_SGS.TR_DIARIA, 'TR'),
  ])

  const obtidas = [cdi, selicOver, metaSelic, ipca, tr].filter((x) => x !== null).length
  if (obtidas === 0) {
    const anterior = snapshotAnterior()
    if (anterior !== null) {
      console.warn('\nNenhuma série obtida. Mantendo o snapshot anterior — o build segue.')
      return
    }
    throw new Error(
      'Nenhuma série obtida e não há snapshot anterior. ' +
        'Rode com rede disponível ao menos uma vez.',
    )
  }
  if (obtidas < 5) {
    console.warn(`\nAviso: só ${obtidas} de 5 séries obtidas. As demais mantêm o valor anterior.`)
  }

  const geradoEm = toISO(hojeUTC())
  const conteudo = `/**
 * ARQUIVO GERADO — não edite à mão.
 * Produzido por scripts/snapshot-mercado.ts em ${geradoEm}.
 *
 * É o último recurso do app quando o BCB não responde e não há cache. Os valores
 * estão em FRAÇÃO (0.1415 = 14,15% a.a.), como o resto do motor.
 */
import { D } from '@core/decimal.js'

export const SNAPSHOT_GERADO_EM = '${geradoEm}'

export const SNAPSHOT_MERCADO = {
${entrada('cdi', cdi)}
${entrada('selicOver', selicOver)}
${entrada('metaSelic', metaSelic)}
${entrada('ipcaMensal', ipca)}
${entrada('tr', tr)}
} as const
`

  writeFileSync(DESTINO, conteudo, 'utf8')
  console.log(`\nSnapshot escrito em ${DESTINO}`)
}

const entrada = (chave: string, e: EntradaSnapshot | null): string =>
  e === null
    ? `  // ${chave}: série indisponível na geração deste snapshot`
    : `  ${chave}: { valor: D('${e.valor}'), dataReferencia: '${e.dataReferencia}' },`

/** Data de hoje em UTC, sem passar por PlainDate (que proíbe Date por bons motivos). */
function hojeUTC(): { y: number; m: number; d: number } {
  const agora = new Date()
  return { y: agora.getUTCFullYear(), m: agora.getUTCMonth() + 1, d: agora.getUTCDate() }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

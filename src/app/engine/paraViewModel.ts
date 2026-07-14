import type { Comparacao, ItemComparado } from '@compare/comparador.js'
import { descreverIndexador } from '@indexers/types.js'
import { indexadorDe, type EventoFluxo, type ResultadoSimulacao } from '@products/types.js'
import { formatData, formatMoeda, formatMoedaComSinal, formatPercent, formatPrazo } from '../format/index.js'
import type { ComparacaoVM, EventoVM, LinhaCusto, ResultadoVM } from './viewmodels.js'

const ROTULO_CLASSE: Record<string, string> = {
  CDB: 'CDB', RDB: 'RDB', LC: 'LC',
  LCI: 'LCI', LCA: 'LCA',
  POUPANCA: 'Poupança',
  TESOURO: 'Tesouro Direto',
  CRI: 'CRI', CRA: 'CRA',
  DEBENTURE: 'Debênture',
  FUNDO: 'Fundo de renda fixa',
}

const ROTULO_EVENTO: Record<string, string> = {
  APLICACAO: 'Aplicação',
  RENDIMENTO: 'Rendimento bruto',
  IOF: 'IOF',
  IR: 'Imposto de Renda',
  COME_COTAS: 'Come-cotas',
  CUSTODIA_B3: 'Custódia B3',
  TAXA_ADM: 'Taxa de administração',
  CUPOM: 'Cupom',
  RESGATE: 'Resgate',
}

const eventoParaVM = (e: EventoFluxo): EventoVM => ({
  data: formatData(e.data),
  tipo: e.tipo,
  rotulo: ROTULO_EVENTO[e.tipo] ?? e.tipo,
  valor: formatMoedaComSinal(e.valor),
  saldoApos: formatMoeda(e.saldoApos),
  memoria: e.memoria,
  negativo: e.valor.isNegative(),
})

/**
 * Linhas de custo com a soma fechando na tela.
 *
 * Custo zero vira "—" em vez de sumir: provar que o IOF foi considerado e deu zero é
 * informação; esconder a linha faz o usuário achar que foi esquecido.
 */
function custosParaVM(r: ResultadoSimulacao): LinhaCusto[] {
  const add = (rotulo: string, v: (typeof r.custos)['ir']): LinhaCusto => ({
    rotulo,
    valor: v.isZero() ? '—' : formatMoedaComSinal(v.negated()),
    zerado: v.isZero(),
  })
  return [
    add('Imposto de Renda', r.custos.ir),
    add('IOF', r.custos.iof),
    add('Come-cotas', r.custos.comeCotasAcumulado),
    add('Custódia B3', r.custos.custodiaB3),
    add('Taxa de administração', r.custos.taxaAdm),
  ]
}

function resultadoParaVM(item: ItemComparado, empateTecnico: boolean): ResultadoVM {
  const r = item.resultado
  const inv = r.investimento

  const regra = r.regrasAplicadas.find((x) => x.descricao.startsWith('IR')) ?? r.regrasAplicadas[0]

  return {
    id: inv.id,
    nome: inv.apelido ?? `${ROTULO_CLASSE[inv.classe] ?? inv.classe} ${descreverIndexador(indexadorDe(inv))}`,
    classe: ROTULO_CLASSE[inv.classe] ?? inv.classe,
    indexador: descreverIndexador(indexadorDe(inv)),

    valorAplicado: formatMoeda(r.valorAplicado),
    valorBruto: formatMoeda(r.valorBruto),
    valorLiquido: formatMoeda(r.valorLiquido),
    rendimentoLiquido: formatMoeda(r.rendimentoLiquido),

    custos: custosParaVM(r),
    custoTotal: r.custos.total.isZero() ? '—' : formatMoedaComSinal(r.custos.total.negated()),

    rentabilidadeLiquida: formatPercent(r.rentabilidade.liquida),
    rentabilidadeLiquidaAA: formatPercent(r.rentabilidade.liquidaAA252),
    ...(item.percentualCdiEquivalente !== undefined
      ? { percentualCdiAcumulado: formatPercent(item.percentualCdiEquivalente, 1) }
      : {}),

    aliquotaIR: r.aliquotaIRNominal.isZero() ? 'Isento' : formatPercent(r.aliquotaIRNominal, 1),
    aliquotaIRFracao: r.aliquotaIRNominal.isZero() ? null : r.aliquotaIRNominal.toNumber(),
    // A razão junto do número: "IR 15,0% — prazo de 731 dias, acima de 720".
    aliquotaIRComRazao: regra?.descricao ?? '—',

    prazo: formatPrazo(r.diasCorridos, r.diasUteis),
    eventos: r.eventos.map(eventoParaVM),
    regras: r.regrasAplicadas.map((x) => ({ descricao: x.descricao, fundamentoLegal: x.fundamentoLegal })),
    avisos: r.avisos.map((a) => ({ tipo: a.tipo, severidade: a.severidade, mensagem: a.mensagem })),

    ordenacao: { rendimentoLiquido: r.rendimentoLiquido.toNumber() },
    // Num empate técnico ninguém é coroado: a diferença é ruído.
    vencedor: item.vencedor && !empateTecnico,
    ...(item.diferencaParaVencedor.isZero()
      ? {}
      : { diferencaParaVencedor: formatMoedaComSinal(item.diferencaParaVencedor) }),
  }
}

export const paraViewModel = (c: Comparacao): ComparacaoVM => ({
  itens: c.itens.map((i) => resultadoParaVM(i, c.empateTecnico)),
  veredito: c.veredito,
  empateTecnico: c.empateTecnico,
})

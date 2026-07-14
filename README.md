# Calculadora de Renda Fixa

Compare investimentos de renda fixa brasileiros pelo que realmente importa: **o que sobra no bolso depois do imposto**.

Responde a pergunta clássica — *"esse CDB de 110% do CDI é melhor que essa LCA de 95%?"* — e mostra a conta inteira, para você poder auditar cada centavo.

- **Sem backend.** Site estático, publicável em qualquer host.
- **Funciona offline.** Os dados do Banco Central são enriquecimento, não dependência.
- **Auditável.** Cada número traz a fórmula, a alíquota aplicada e o fundamento legal.

## Rodando

```bash
npm install
npm run dev        # http://localhost:5173
```

| Script | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run verificar` | Tipos + lint + testes (rode antes de commitar) |
| `npm run test` | Só os testes (265) |
| `npm run build` | Busca o snapshot do BCB, checa tipos e gera `dist/` |
| `npm run snapshot` | Só atualiza o snapshot de mercado |

## O que ele cobre

**Produtos:** CDB/RDB/LC · LCI/LCA · Poupança · CRI/CRA · Debêntures (incentivadas ou não) · Fundos de renda fixa com come-cotas.
Tesouro Direto está implementado e testado no motor, mas ainda não aparece na interface — ver [CLAUDE.md](./CLAUDE.md).

**Cálculo:** base 252 dias úteis com calendário de feriados ANBIMA · fator DI pela metodologia CETIP/B3 (truncamento em 8/16 casas) · IR regressivo · IOF dos 30 dias · come-cotas em cotas · custódia B3 · marcação a mercado.

**Indexadores:** % do CDI · Prefixado · IPCA+ · Selic+.

## Por que confiar nos números

O preço do Tesouro é conferido contra o **arquivo oficial do Tesouro Nacional** — 60 linhas reais de `PrecoTaxaTesouroDireto.csv`, ao centavo. Esse teste sozinho valida calendário, base 252, convenção de intervalo e arredondamento de uma vez.

A tributação tem **100% de cobertura** (statements, branches, funções e linhas), incluindo uma trava contra a MP 1.303/2025 — que **caducou** em outubro de 2025 e nunca entrou em vigor, apesar de boa parte do conteúdo na internet descrevê-la como lei.

Toda simulação pós-fixada é marcada como **projeção**: o rendimento real de um papel pós-fixado só é conhecido no vencimento, e o app diz isso em vez de fingir precisão.

## Três coisas que este app faz e a maioria não

**Admite empate.** Com CDI a 10,65% em 2 anos, um CDB de 110% e uma LCA de 95% diferem em **R$ 0,65** sobre R$ 10.000. Anunciar um vencedor aí é tecnicamente verdade e praticamente mentira — leva a decidir pelo número errado. O app diz *"empatam na prática: decida pela liquidez, pela carência e pelo FGC"*.

**Não usa a regra de bolso do gross-up.** A fórmula `95%/0,85 = 111,76%` assume imposto sobre a *taxa*, mas o IR incide sobre o *ganho acumulado, só no resgate* — o papel tributado ganha um diferimento que cresce com a taxa:

| CDI | Equilíbrio real | Gross-up diz | Quem ganha |
|---|---|---|---|
| 6,00% | 110,73% | 111,76% | LCA 95% |
| 10,65% | 110,03% | 111,76% | LCA 95% |
| **14,15%** | **109,55%** | 111,76% | **CDB 110%** |

Com o CDI a 14,15%, **o CDB de 110% ganha** — e a regra de bolso faria você recusar o melhor negócio. O app resolve o equilíbrio por bisseção sobre a simulação real.

**Explica a marcação a mercado sem causar pânico.** Separa o *carrego* (o que o tempo rendeu) do *efeito da taxa*, porque o total sozinho engana: um título pode subir de preço mesmo com a taxa em alta.

## Arquitetura

```
src/core/       aritmética exata (decimal.js), datas sem fuso, calendário ANBIMA
src/tax/        regras tributárias VERSIONADAS por vigência — a lei é dado, não código
src/indexers/   fator DI (CETIP), prefixado, IPCA, spread
src/market/     MarketData injetável + cliente BCB + snapshot do build
src/products/   simulação por produto; tesouro/ tem pricing, duration, marcação
src/compare/    comparador, veredito, equivalência exata
src/fgc/        cobertura por CPF e instituição
src/app/        React. NÃO conhece regra fiscal — renderiza o que o motor devolve
```

Duas regras de lint sustentam isso: o motor **nunca** importa a UI, e a UI **nunca** toca em `Decimal` fora de `app/engine` e `app/format`.

## Licença

Uso pessoal. Não é recomendação de investimento.

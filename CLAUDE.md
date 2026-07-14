# CLAUDE.md — Calculadora de Renda Fixa

Contexto para o Claude Code trabalhar neste repositório.
**Idioma do projeto: português do Brasil** — código, comentários, commits e conversa.

---

## Onde retomar (próxima sessão)

**Sprint 1 encerrada com o motor completo e o app funcionando.** 265 testes verdes, `tsc` e `eslint` limpos.

### Próxima tarefa: levar o Tesouro Direto para a interface

É a única funcionalidade prometida ao usuário que ainda não está na tela. **O motor já faz tudo e está testado** — falta só a UI.

O que já existe e pode ser usado direto:
- `src/products/tesouro/pricing.ts` — LTN, NTN-F, LFT, NTN-B, NTN-B Principal (verificado contra o arquivo oficial)
- `src/products/tesouro/marcacao-mercado.ts` — `marcarAMercado()` devolve `carrego`, `efeitoMarcacao`, `duration`, `sensibilidade[]` (5 cenários de taxa) e `explicacao` em português
- `src/products/tesouro/duration.ts`, `custodia-b3.ts` (com rateio da isenção de R$ 10 mil)

O que falta:
1. Adicionar `TESOURO` ao `src/app/produtos/registry.ts` com campos condicionais: título (lista de vencimentos), taxa contratada e o toggle **"vou resgatar antes do vencimento"** → data de resgate + taxa de venda.
2. Ensinar `simular()` em `src/products/engine.ts` a despachar para o Tesouro (como já faz com `POUPANCA` e `FUNDO`). **Não adapte na UI** — ver "Erros que já cometi" abaixo.
3. Criar `src/app/funcionalidades/PainelMarcacao.tsx`: taxa contratada → taxa de venda, PU → PU, decomposição carrego/marcação, e a tabela de sensibilidade (tabela, não gráfico — o usuário não pediu gráficos).
4. O VNA de NTN-B/LFT hoje é **parâmetro**, não calculado. Decidir de onde vem (o usuário informa? busca da API do Tesouro?) antes de expor IPCA+ e Selic na UI.

### Depois disso
- **Verificar TR e a regra do dia 1º da poupança** contra a Calculadora do Cidadão do BCB (ver "Dívidas técnicas").
- Página "Como calculamos" (metodologia), linkada das sanfonas de auditoria.
- Link compartilhável (`?v=1&c=<base64url>`), gráficos, aportes recorrentes, exportação — todos **adiados de propósito**; o usuário escolheu só o comparador.

---

## Comandos

```bash
npm run dev         # http://localhost:5173
npm run verificar   # tipos + lint + testes — RODE ANTES DE COMMITAR
npm run build       # snapshot do BCB + typecheck + build estático
npm run snapshot    # só atualiza src/market/providers/snapshot.gerado.ts
```

Para ver o app de verdade (testes verdes não provam que a tela funciona — ver "Erros que já cometi"):
```bash
npm run build && npx vite preview --port 4173
# depois dirija com Playwright: já está instalado como devDependency
```

---

## Arquitetura

```
src/core/       decimal.js (precisão 40), PlainDate sem fuso, calendário ANBIMA
src/tax/        regras VERSIONADAS por vigência — a lei é DADO, não código
src/indexers/   fator DI (CETIP), prefixado, IPCA (ciclo dia-15), spread
src/market/     MarketData injetável (interface) + cliente SGS + snapshot
src/products/   engine.ts orquestra; poupanca/fundos/tesouro têm mecânica própria
src/compare/    comparador, veredito, equivalência exata por bisseção
src/fgc/        cobertura por CPF e instituição
src/app/        React. NÃO conhece regra fiscal.
```

### As três regras que sustentam tudo

1. **O motor não conhece a UI.** Sem React, sem I/O, sem `fetch`. Travado por lint.
2. **A UI não conhece regra fiscal.** Ela renderiza `regrasAplicadas[]`, `avisos[]` e `custos` que o motor devolve, com fundamento legal. Se a UI precisar "saber" que LCI é isenta, é bug de contrato.
3. **A UI não toca em `Decimal`** fora de `app/engine` e `app/format`. Travado por lint.

O lint usa **denylist** (`src/**` exceto `src/app/**`), não allowlist de diretórios: já aconteceu de criar `src/fgc/` e o código novo escapar em silêncio das regras anti-float.

### Convenções não negociáveis

- **Taxas são FRAÇÃO** em todo o motor (`0.1415` = 14,15% a.a.; `1.10` = 110% do CDI). A multiplicação por 100 acontece só em `app/format`. Travado por `verificarContrato()`, que roda no boot do app.
- **Truncar ≠ arredondar.** CETIP trunca (TDI 8 casas, fator DI 16, cotação Tesouro 4, PU 2); a Receita arredonda half-up (tributos e reais, 2). Nunca inverta.
- **Acumule FATOR, não reais.** Arredondar o saldo dia a dia acumula erro. Converta para moeda uma vez, no evento. *Exceção legítima: a poupança credita em reais todo mês.*
- **Intervalo `[início, fim)`** em toda contagem de dias.
- **Proibido no motor**: `toFixed`, `Math.round`, `parseFloat`, `new Date`. `brl()`/`txt()` em `core/decimal.ts` são o único ponto autorizado a chamar `Decimal.toFixed`.

---

## Fatos do domínio que custaram caro descobrir

Não "corrija" nenhum destes sem ler o teste que os trava.

### A MP 1.303/2025 CADUCOU
Em outubro de 2025, sem virar lei. Portanto **em 2026**: LCI, LCA, CRI, CRA e debêntures incentivadas seguem **isentas** de IR para PF; a **tabela regressiva continua** (22,5 / 20 / 17,5 / 15). **NÃO existe alíquota única de 17,5%.** Muito conteúdo publicado descreve a regra que nunca entrou em vigor. `tests/unit/tributacao.test.ts` trava isso.

### "Base 252" é convenção, não contagem
Nenhum ano tem 252 dias úteis. 2026 tem **249**. O ano de 15/07/2026 a 15/07/2027 tem **250**. Sempre conte pelo calendário; nunca assuma 252.

### O PU do Tesouro é de liquidação em D+1
Descoberto rodando as duas hipóteses contra o arquivo oficial: D+1 acerta 60/60, data-base acerta 0/60. O CSV publica a taxa com 2 casas, então o PU **não é exatamente reconstruível** — a verificação sem folga é a **ida-e-volta** (extrair a taxa do PU oficial e arredondar).

### 95% do CDI ≠ 95% do CDI acumulado
Capitalização é convexa. Um papel de 95% entrega, do CDI acumulado: 95,000% em 1 dia · 94,757% em 1 ano · 94,508% em 2 anos · 92,250% em 10 anos. **Rotule sempre "% do CDI acumulado no período"** — quem digita 95 e lê 94,5 acha que é bug.

### O gross-up analítico engana
`i/(1−t)` assume imposto sobre a taxa; o IR incide sobre o ganho acumulado, **só no resgate** — o tributado ganha um diferimento que cresce com a taxa. Com CDI a 14,15%, um **CDB de 110% ganha** de uma LCA de 95%, e a fórmula diria o contrário. Use sempre `equivalenciaExata` (bisseção sobre `simular()`).

### Séries do BCB: diária vs anualizada
Mesma taxa, duas séries, valores completamente diferentes no mesmo dia:
`12` = CDI diário (`0.052531`) · `4389` = CDI anual (`14.15`) · `11` = Selic over **diária** · `1178` = Selic over **anual**.
Usamos sempre as anualizadas. Trocar subestima o rendimento em ~270×.
E **meta Selic (432) ≠ Selic over (1178)**: a poupança usa a meta; a LFT usa a over.

### A TR não é mensal
A série 226 publica um valor **por data-base**, válido por um mês: `{"data":"12/07/2026","dataFim":"12/08/2026"}`. A poupança usa a TR da data-base em que o período **começou**. Daí `trDoPeriodo(inicio)`, não `trDoMes(data)`.

### Outras
- **IOF antes do IR, sempre.** O IOF incide sobre o rendimento; o IR sobre o que sobra. Inverter custa R$ 6,75 a mais por R$ 1.000 num CDB de 29 dias. Travado num caminho único (`tax/apply.ts`).
- **Come-cotas é cobrado em COTAS**, não em dinheiro. A cota não muda; a quantidade cai.
- **Poupança**: só rende no aniversário mensal (resgatar um dia antes perde o mês). Depósito em 29/30/31 aniversaria no dia 1º.
- **Isenção de custódia do Tesouro Selic** é por CPF sobre o **excedente**, não tudo-ou-nada.
- **`% do CDI` e `CDI + spread` são multiplicativos e mutuamente exclusivos.** Nunca converta um no outro.
- **IPCA + spread é multiplicativo**: IPCA de 4,9% + 6% dá 11,15%, não 10,9%.

---

## Erros que já cometi neste projeto

Registrados para não repetir.

**Chutei valores de teste em vez de verificar.** Escrevi "252 dias úteis em 2026" (são 249), "730 dias corridos" (são 731, 2028 é bissexto), fator DI 1.106479 (é 1.106498). Em **todos** os casos o código estava certo e a expectativa era invenção minha. **Quando um teste falha, verifique por caminho independente** (laço manual, `ln/exp`, dado oficial) antes de tocar em qualquer lado.

**Confiei em testes verdes para dizer que a UI funciona.** Os 265 testes passavam enquanto a tela mostrava `Aplicação de 10000.00` para um brasileiro e o destaque da faixa de IR **nunca acendia** (comparava `"15,0%"` com `"15%"`). **Rode o app e olhe a tela.**

**Meus testes usavam CDI de 10,65%; o real é 14,15%** — e a conclusão se inverte. Teste com dados reais.

**Escrevi um adaptador que fingia que um fundo era uma LCI** para caber no comparador. Exibiria "Isenta de IR" e "FGC" num fundo — mentira na cara do usuário. **Quando um produto não cabe no caminho genérico, despache no motor**, não disfarce na UI.

**Deixei a taxa de administração dar positiva com taxa zero**, por derivá-la de uma subtração que capturava o custo de oportunidade do come-cotas.

**Ancorei o aniversário da poupança um mês cedo demais**, dando um mês de juros por um dia de aplicação.

---

## Dívidas técnicas conhecidas

| Item | Situação |
|---|---|
| **Marcação a mercado fora da UI** | Motor pronto e testado; falta a interface. É a próxima tarefa. |
| **VNA é parâmetro, não calculado** | Ancorado num valor publicado de propósito (reconstruir desde 2000 acumularia arredondamento em 25 anos). Decidir a fonte antes de expor NTN-B/LFT na UI. |
| **TR e regra do dia 1º da poupança** | **Pendente de verificação** contra a Calculadora do Cidadão do BCB. A norma é ambígua e a leitura adotada está documentada em `src/products/poupanca.ts`. |
| **IPCA projetado** | Projeta o último IPCA constante e marca `PROJETADO`. Prazos longos pediriam a API Focus/Olinda. |
| **TR + spread** | Não suportado fora da poupança: exige o redutor R. **Lança erro explícito** em vez de inventar número. |
| **Sem persistência / URL** | O estado vive só em memória. `persist` do Zustand e link compartilhável estão adiados. |

---

## O que foi feito na Sprint 1

Motor completo e app funcionando, verificado num browser real.

- **Fase 0** — Fundação: `decimal.js` (precisão 40, `pow` fracionário validado), `PlainDate` sem fuso, calendário ANBIMA (Páscoa por Butcher conferida contra 12 anos), lint anti-float verificado com arquivo-canário.
- **Fase 1** — Tributação versionada: registry por vigência, resolver por fato gerador, IR regressivo, isenções, IOF, ordem IOF→IR travada. **100% de cobertura.** Trava anti-MP1303 e mecanismo de direito adquirido testado.
- **Fase 2** — Fator DI (CETIP, truncamento 8/16), prefixado, spread, `MarketData` injetável, CDB/LCI/LCA/CRI/CRA/debêntures. Memo da TDI: suíte de 68s → 4,9s.
- **Fase 3** — Tesouro: LTN, NTN-F, LFT, NTN-B, NTN-B Principal, duration, custódia com rateio, marcação decomposta em carrego + efeito. **Golden test contra o arquivo oficial: 60/60 ao centavo.**
- **Fase 4** — Poupança (aniversário, regra dos 8,5%, dia 1º), fundos com come-cotas em cotas, IPCA com ciclo dia-15 e VNA, FGC.
- **Fase 5** — Cliente SGS (detecta HTML com status 200), snapshot gerado no build e commitado.
- **Fase 6** — App React: comparador N-up, veredito com equivalência exata, camada de confiança (memória, tabela de IR destacada, fundamento legal), cascata cache → BCB → snapshot, mobile-first.

**Números:** 265 testes · 12 arquivos · 100% de cobertura em `tax/` · build de 79 KB comprimido.

---

## Ao trabalhar aqui

- Rode `npm run verificar` antes de commitar.
- Commits e comentários em **português**.
- Ao mexer em regra fiscal: a mudança é uma **entrada no registry** com vigência, não um `if`. Se você está escrevendo `if (ano >= …)`, pare.
- Ao mudar um número que um teste trava: **verifique por caminho independente primeiro**. O teste provavelmente está certo.
- Ao mexer na UI: **rode o app e olhe**.

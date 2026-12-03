# Latência dos guards (D12)

Pergunta: vale trocar os processos Node dos guards por um dispatcher único (T021)?

Ferramenta: `node scripts/bench-hooks.mjs [--n 30] [--json]` (sem dependências; só escreve em tmpdir).
Mede, com wall-clock de `spawnSync` e 1 aquecimento descartado: (a) `node -e 0`; (b) cada guard real com payload das
fixtures (caso que não bloqueia); (c) cada guard com os `import './lib/*'` trocados por stubs; (d) protótipo de
dispatcher que importa todos os guards e despacha pelo `tool_name` (arquivo temporário gerado pelo script).

## Hipótese e regra (research.md D12)

- Hipótese a refutar: "o custo está nos imports, não no startup do Node". Se p95(guard sem imports) ~ p95(guard real),
  os imports não pesam e o dispatcher não ajuda.
- Regra numérica: ADOTAR só se p95(dispatcher) <= 0,7 x p95(guard atual) **e** ganho absoluto >= 50 ms por chamada.
- O Claude Code roda em paralelo todos os hooks que casam; cada chamada paga, no máximo, 1 processo Node por guard.

## Medição

Ambiente: Windows 10 (10.0.19045), Node v22.12.0, 2026-11-23. **Máquina com carga (~40% de CPU por indexadores em
segundo plano), não idle**; por isso foram feitas 3 execuções de N=30. Valores em ms.

Execução 1 (`--n 30`):

| variante | p50 | p95 | max |
|---|---:|---:|---:|
| a: `node -e 0` | 47,6 | 56,3 | 86,0 |
| b: guard-grep-symbol | 82,2 | 200,5 | 203,4 |
| b: guard-shell-grep | 119,3 | 224,3 | 310,7 |
| b: guard-read | 158,0 | 213,3 | 216,0 |
| b: guard-throwaway | 75,4 | 125,8 | 139,9 |
| b: guard-dotnet-gdrive | 69,4 | 89,0 | 94,6 |
| c: guard-grep-symbol sem imports | 70,1 | 91,6 | 113,9 |
| c: guard-shell-grep sem imports | 78,9 | 136,3 | 182,5 |
| c: guard-read sem imports | 68,2 | 115,1 | 246,0 |
| c: guard-throwaway sem imports | 61,5 | 69,7 | 72,7 |
| c: guard-dotnet-gdrive sem imports | 64,4 | 117,5 | 144,5 |
| d: dispatcher (payload Bash) | 84,2 | 137,9 | 145,4 |
| d: dispatcher (payload Read) | 86,6 | 121,0 | 144,8 |

Resumo das 3 execuções (p50 / p95):

| comparação | exec. 1 | exec. 2 | exec. 3 |
|---|---|---|---|
| `node -e 0` (piso) | 47,6 / 56,3 | 54,6 / 71,6 | 49,3 / 55,6 |
| guard-shell-grep real | 119,3 / 224,3 | 78,6 / 120,6 | 71,6 / 91,0 |
| guard-shell-grep sem imports | 78,9 / 136,3 | 116,3 / 242,9 | 73,9 / 103,0 |
| guard-read real | 158,0 / 213,3 | 81,0 / 132,4 | 75,3 / 126,0 |
| guard-read sem imports | 68,2 / 115,1 | 150,8 / 256,1 | 65,3 / 73,0 |
| dispatcher (Bash) | 84,2 / 137,9 | 76,2 / 103,6 | 72,8 / 86,1 |
| dispatcher (Read) | 86,6 / 121,0 | 84,7 / 140,2 | 74,4 / 94,3 |

## Leitura

- Imports não pesam: guard sem imports é mais lento que o real em metade das medições (ruído de carga) e igual no
  p50 quando a máquina acalma (exec. 3: 71,6 vs 73,9). Hipótese "o custo está nos imports" **refutada**.
- O guard custa ~20-30 ms sobre o piso do Node (exec. 3: 71-75 ms contra 49 ms). O dispatcher, que carrega os 5
  guards, fica no mesmo p50 do guard isolado (73-76 ms): não elimina o startup do Node, só o repete uma vez.
- Ganho máximo teórico por chamada = custo do guard sobre o piso (~25 ms) < 50 ms exigidos. O p95 oscila com a carga:
  a regra do p95 passou em 2 de 3 execuções e falhou na outra (exec. 2: 103,6 contra 0,7 x 131,3 = 91,9), sem padrão
  que sobreviva à variação entre execuções.

## Veredito: NÃO ADOTAR

Ganho estável < 50 ms (limitado pelo piso de ~50 ms do Node, que o dispatcher também paga) e regra do p95 instável.
T021 fica como N/A. Reavaliar só se um guard novo adicionar imports pesados ou se uma medição em máquina idle
(`node scripts/bench-hooks.mjs --n 30`, repetida 3 vezes) passar a regra em todas as execuções.

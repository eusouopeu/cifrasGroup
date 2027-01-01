# Tela da música, áudio, exercícios e prática

Quando ler: ao mexer em ritmo/metrônomo, rolagem, afinador, voz, exercícios de ouvido, seções da cifra, gravações ou metas de prática.
Fonte de verdade para: comportamento do áudio, dos exercícios e das contas de prática.
Atualizado em: 01/01/2027 (movido do `CLAUDE.md`).

## O que é uma linha de acordes

Basta um token desconhecido para a linha inteira virar letra (sem cor e sem
transpor), embora a edição "marcar acordes" mostre cada acorde em laranja.
`cifra/parse.ts` tolera o que o CifraClub mistura na linha: nome da seção
(`[Intro] Bm7  E7`, separado em seção + acordes e sempre visível, mesmo com
tablatura oculta), separadores (`|`, `-`, `/`) e repetições (`2x`, exibidas em
cinza e não transpostas). Em `theory/chord.ts`, grau depois de barra é tensão
(`Am7/9`, `C#m7/5-`); nota depois de barra é baixo.

## Painel Ritmo compacto

O bloco do metrônomo é uma linha só: tocar/parar, bpm, ícone de alto-falante
(no lugar do rótulo "Tocar") e os chips batida/metrônomo.

## O que sai no alto-falante (painel Ritmo)

Batida (`playPattern`) e clique do metrônomo (`playClick`) são independentes no
motor (`audio/metronome.ts`) desde sempre, mas viviam em dois ícones sem rótulo
e ninguém descobria que dava para tocar **só a batida**. Agora são dois chips
rotulados ("Tocar: batida / metrônomo"), com aviso quando os dois estão
desligados. O ajuste fino de bpm (−5/−1/+1/+5 e "usar N bpm") saiu do painel:
o rodapé da tela da música já tem −1/+1 e escolher uma batida traz o andamento
sugerido dela.

## Rolagem automática

Duas fontes de velocidade, ambas em px/s e calculadas em `store/songActions.ts`
(`manualScrollPxPerSecond`, `bpmScrollPxPerSecond`): o slider manual e a sincronia
com o metrônomo (`SongSettings.scrollSyncBpm`), que desce uma linha da cifra por
compasso. A altura da linha é **medida no DOM** (`useCifraLineHeight`), nunca
calculada a partir do tamanho da fonte. `useAutoScroll` só recebe o resultado.

### Rolagem inteligente

Terceira forma de rolar (botão ✦ no controle de rolagem): o microfone liga só
por esse botão e, a cada 0,5 s, `identifyChord` reconhece o acorde tocado.
`store/chordFollow.ts` decide o destino: compara só a tríade, leva o som de
volta à forma do braço (capo + afinação uniforme, ex.: meio tom abaixo; Drop D
não desloca) e procura até 8 acordes à frente. Duas leituras iguais seguidas
antes de mexer na tela; se a pessoa rolou à mão para longe, recomeça da linha
visível. Ligada, a rolagem por velocidade fica parada.

## Modo tocar e tela acesa

O último botão do cabeçalho da música (`playMode` em `SongView`) deixa na tela só
a cifra e a `StripBar` da rolagem, reduzida a pausar, velocidade e sair. O
gravador flutuante continua, porque fechá-lo encerraria a gravação. Ao sair com
a rolagem andando, o controle completo permanece aberto. A tela fica acesa
enquanto houver música aberta (`useWakeLock(true)`).

## Restaurar a cifra

O botão "Restaurar" aparece no fim da barra de ferramentas só quando algo mudou a
cifra (`cifraChanged`, em `store/songActions.ts`) e o aviso oferece "Desfazer".

## O que conta como prática

`store/practiceClock.ts` mede a sessão e `usePracticeTracking` a reporta ao sair
da música, trocar para a próxima da lista ou mandar o app para segundo plano.
Conta o tempo com a música aberta; sem toque nem rolagem por 10 minutos, para.
Metrônomo e rolagem inteligente ligados contam sempre. Menos de 1 minuto não vira
sessão. Os totais anteriores a 30/12/2026 são só do metrônomo.

## Resumo de prática aparece em duas telas

`store/practiceSummary.ts` (`practiceSummary` + `formatPracticeTotal`) é a conta
única usada por Início e por Configurações. Início mostra o trio de números logo
abaixo da busca, que é onde o usuário passa todo dia; Configurações mantém a
versão em prosa. Não duplicar a conta numa terceira tela — importar daqui.

## Afinador só escuta quando mandam

`Tuner` abre com o microfone **desligado** (`listenOn`, botão "começar a
escutar" / "parar de escutar"), nas duas formas de uso (aba Afinação e folha
aberta pela música). Com a escuta sempre ligada, o ponteiro reagia a TV, conversa
e ruído ambiente sem ninguém ter tocado uma corda — é a regra geral de microfone
contínuo deste CLAUDE.md aplicada aqui.

### Modos do afinador

Automático (corda mais próxima da afinação escolhida), corda a corda (mede
contra a corda tocada no chip, mesmo muito longe do tom; dobra erro de oitava)
e cromático (nota mais próxima). Nos modos com corda-alvo aparece "aperte" ou
"afrouxe". Conta em `audio/tunerTarget.ts`; o modo fica em
`localStorage` (`cifrasgroup:tunerMode`).

### Cordas já afinadas

Nos modos com corda-alvo, a corda com leitura estável ganha um ✓ (`tunedVerdict`).
As marcas recomeçam ao ligar o microfone ou trocar de afinação.

## Cards dos exercícios

Cada `ExerciseDef` tem `description`: uma linha dizendo o que o ouvido treina.
A lista (`exercises/ExercisesTab.tsx`) mostra ícone, título, essa descrição,
nível em pontinhos (`MAX_LEVEL` vem de `exercises/progress.ts`) e % de acerto.
Antes eram cinco botões idênticos que só diferiam no número do nível — não dava
para saber o que cada um cobrava nem por onde começar. Exercício novo entra com
`description` preenchida.

Desde 01/10/2026 a `description` fica atrás do ⓘ (`Ajuda`) no card, não
impressa: o card mostra ícone, título, pontinhos de nível e % de acerto. Ordem
da lista: ouvido musical (intervalos, acordes, campo harmônico, ditado rítmico)
e depois mixagem (EQ, pan, delay, compressão).

## Exercícios de EQ/pan/delay/compressão usam música real

O loop sintético (tríade em pluck) soava artificial demais para treinar
ouvido. Agora os quatro jogos tocam trechos de 20 s de faixas de Kevin MacLeod
(incompetech.com, **CC BY 4.0** — exige crédito, mostrado no rodapé da rodada),
catalogados em `exercises/samples.ts` e guardados em `public/exercise-samples/`
(AAC 128 kbps, ~330 KB cada). `audioEffects.ts#playSample` normaliza volume
por RMS, corta o que estava tocando antes (A e B nunca se sobrepõem), aceita
cadeia de efeito `{ input, output }` e cai no loop sintético se o arquivo
falhar. Pan soma a música em mono antes do panner; delay soma seco + eco;
compressão tem ganho de compensação para não ser julgada só pelo volume.
Trecho novo: só com licença que permita uso em app (CC0/CC BY) e com crédito.

## Aba "Voz" mora em Afinação, não em Acordes

VoiceLab (retrato de timbre por microfone) foi movido do painel Acordes da
tela da música para dentro da aba raiz Afinação (toggle Afinação/Voz), porque
não é uma função de acorde — ficava enterrada no 3º nível de navegação sem
necessidade.

## Seções da cifra

`cifra/sections.ts` lista as seções ([Intro], [Refrão]…; repetidas ganham
número). Na tela da música viram chips (`SectionChips` em `song/parts.tsx`):
tocar pula, segurar liga o loop da seção. O botão de loop da barra de rolagem,
sem texto selecionado, repete a seção que está no topo da tela (equivalente
sem gesto).

## Meta semanal e "para praticar"

`DB.practiceDays` (ms por dia local) e `DB.weeklyGoalMin` alimentam
`store/practiceGoals.ts` (semana de segunda a hoje, sequência de dias,
`songsToPractice`). O cartão do Início (`PracticeCard`) substituiu o trio de
números; a meta se escolhe tocando nele ou em Configurações → Prática.

## Comparar gravações

Na aba Gravações, com 2+ tomadas do mesmo tipo, o ícone de balança abre
`RecordingCompare`: A (mais antiga) × B (mais recente) por padrão, um player
com chave A|B que mantém o ponto ao trocar.

## Tom, trocas manuais e capotraste

`cifra/keySpelling.ts#keyTransposer` estima o tom uma vez e move todos os
acordes junto com a tônica (D → E dá C#m, não Dbm). `view.move` é o transpositor
da música aberta; não use `transposeSymbol` para texto que aparece na cifra.

`settings.overrides` guarda a troca no tom original (bancos antigos são
convertidos em `store/db.ts#normalize`, com `overridesInOriginalKey`). A ficha do
acorde edita os acordes originais de onde foi aberta, não o símbolo exibido.

`view.capo` é o capotraste em uso: o escolhido à mão ou, no tom original, o do
cabeçalho da cifra. "Detectar tom" desconta esse capo e a afinação.

O loop acrescenta uma folga no fim da cifra para a última seção também voltar.
`SongView` é montada de novo a cada música (`key={song.id}`).

Digitação de acorde exige a terça da tríade, mesmo com 9ª ou #9. Mudou o leitor
de acordes ou a dificuldade: suba `META_VERSION` (`cifra/meta.ts`).

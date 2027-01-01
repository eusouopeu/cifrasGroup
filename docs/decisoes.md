# Decisões

Quando ler: antes de mudar comportamento já decidido.
Fonte de verdade para: o que já foi decidido no projeto (uma linha por decisão).
Atualizado em: 01/01/2027.

Decisão nova entra no topo, com data e onde está detalhada. Decisão ainda em
aberto fica em [pendencias.md](pendencias.md).

| Data | Decisão | Detalhe em |
|---|---|---|
| 01/01/2027 | Troca manual de acorde é guardada no tom original e acompanha a mudança de tom | `docs/musica-e-pratica.md` |
| 01/01/2027 | Ao transpor, sustenido ou bemol sai do tom da música inteira, não de cada acorde | `docs/musica-e-pratica.md` |
| 01/01/2027 | Falha ao ler a biblioteca mostra a tela de erro; nunca abre vazia, para não gravar por cima | `docs/interface.md` |
| 01/01/2027 | Trocar de música na lista recomeça a tela: rolagem no topo, sem painel, loop, metrônomo ou microfone da anterior | `docs/musica-e-pratica.md` |
| 01/01/2027 | Capotraste pedido pela cifra aparece enquanto a música está no tom original | `docs/musica-e-pratica.md` |
| 01/01/2027 | Nome da seção, separadores e "2x" na linha não a desqualificam como linha de acordes; grau depois de barra ("Am7/9") é tensão, não baixo | `docs/musica-e-pratica.md` |
| 30/12/2026 | Voltar do Android fecha a última camada aberta, depois volta ao Início e só então sai | `docs/interface.md` |
| 30/12/2026 | "Restaurar" desfaz tom, capotraste, simplificação, emoção e trocas de acorde; não mexe em andamento, batida, rolagem, afinação e digitações | `docs/musica-e-pratica.md` |
| 30/12/2026 | Corda ganha ✓ no afinador após 0,7 s a até 5 cents do alvo e o perde após 0,7 s a mais de 15 | `docs/musica-e-pratica.md` |
| 30/12/2026 | Prática conta a música aberta, com ou sem metrônomo; para após 10 min sem toque nem rolagem e ignora sessões com menos de 1 min | `docs/musica-e-pratica.md` |
| 30/12/2026 | A tela fica acesa sempre que há música aberta | `docs/musica-e-pratica.md` |
| 30/12/2026 | Modo tocar: um toque deixa só a cifra e a rolagem; o gravador em uso permanece | `docs/musica-e-pratica.md` |
| 07/11/2026 | Rolagem inteligente compara só a tríade (fundamental + maior/menor), pede 2 leituras iguais e só avança até 8 acordes | `docs/musica-e-pratica.md` |
| 07/11/2026 | Ordens "mais antigas/recentes/A–Z" das listas só mudam a exibição; a ordem do repertório (`songIds`) fica intacta | `docs/interface.md` |
| 07/11/2026 | Medley nasce como música nova, com acordes no tom tocado e capo devolvido ao som real | `docs/interface.md` |
| 07/11/2026 | Dependências instaladas com pnpm (`pnpm-lock.yaml`); `package-lock.json` saiu | `../_shared/tech-standards.md` |
| 31/10/2026 | CI no GitHub roda tipos e testes em cada push e PR | `.github/workflows/ci.yml` |
| 14/10/2026 | Ícones sempre em Heroicons; nunca `lucide-react` | `CLAUDE.md`, `docs/interface.md` |
| 14/10/2026 | Documentação segue `../_shared/docs-standards.md` | `CLAUDE.md` |
| 01/10/2026 | Instruções fixas viram o componente Ajuda (ⓘ em balão), seguindo `design-standards.md` e `minimalismo.md` | `docs/interface.md` |
| 01/10/2026 | Banco guarda o tempo praticado por dia (`practiceDays`) e a meta semanal (`weeklyGoalMin`) | `docs/musica-e-pratica.md` |
| 12/09/2026 | Exercícios de mixagem usam trechos de música real; o loop sintético fica só de reserva | `docs/musica-e-pratica.md` |
| 05/09/2026 | Barra de abas só com ícones (nome em `aria-label`/`title`) | `docs/interface.md` |
| 31/08/2026 | Cifras e gravações são salvas em Documentos/CifrasGroup (o download por blob não funciona no WebView); no navegador, download comum | `docs/interface.md` |
| 31/08/2026 | Apagar música só apaga as gravações depois que a janela de desfazer expira | `docs/interface.md` |
| 31/08/2026 | Música de exemplo apagada de propósito não volta (flag persistida) | `docs/interface.md` |
| 31/08/2026 | Paletas de emoção sempre partem dos acordes originais, sem compor transformação sobre transformação | `docs/musica-e-pratica.md` |
| 31/08/2026 | Backup automático semanal só no app nativo, mantendo os 3 mais recentes | `docs/interface.md` |
| 29/08/2026 | Metrônomo toca ao tocar no play, sem contagem antes | `docs/musica-e-pratica.md` |
| 29/08/2026 | Estilos migrados para Tailwind v4 | `docs/interface.md` |
| 13/08/2026 | Biblioteca guardada em IndexedDB | `docs/musica-e-pratica.md` |

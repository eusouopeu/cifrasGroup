import { useMemo, useRef, useState } from 'react'
import { ArrowDownIcon, ArrowLeftIcon, ArrowPathIcon, ArrowsPointingInIcon, ArrowsPointingOutIcon, ArrowUturnLeftIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, MicrophoneIcon, MinusIcon, MusicalNoteIcon, PauseIcon, PencilIcon, PencilSquareIcon, PlayIcon, PlusIcon, SparklesIcon, Squares2X2Icon, StopIcon, VideoCameraIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { chordSequence, guessKeyFromSymbols, guessKeyModeFromSymbols } from '../cifra/parse'
import { buildView, viewToText } from '../cifra/view'
import { rhythmById } from '../data/rhythms'
import { keyName } from '../theory/notes'
import { guessPaletteFromSymbols, PALETTES } from '../theory/palettes'
import { tuningById, type Tuning } from '../theory/tunings'
import type { Song, SongSettings } from '../store/db'
import { bpmScrollPxPerSecond, cifraChanged, cifraSnapshot, DEFAULT_BEATS_PER_LINE, manualScrollPxPerSecond, SCROLL_MAX } from '../store/songActions'
import { useDisplayDefaults } from './DisplayControls'
import { CifraText } from './CifraText'
import { Recorder } from './Recorder'
import { RhythmGrid } from './RhythmView'
import { Tuner } from './Tuner'
import { useMetronome } from '../audio/useMetronome'
import { useWakeLock } from '../hooks/useWakeLock'
import { saveAppFile } from '../native/fileStorage'
import { useToast } from './Toast'
import { ChordMarker } from './song/ChordMarker'
import { ChordSheet } from './song/ChordSheet'
import { ChordStrip } from './song/ChordStrip'
import { BottomBar, EditTitle, SectionChips, StripBar, ToolButton, TransportButton } from './song/parts'
import { listSections } from '../cifra/sections'
import {
  ChordsPanel,
  KeyPanel,
  NotesPanel,
  PalettePanel,
  RhythmPanel,
  SimplifyPanel,
} from './song/panels'
import {
  useAutoScroll,
  useCifraLineHeight,
  usePracticeTracking,
  scrollToLine,
  useSectionLoop,
  useSongSettings,
  useSongShortcuts,
} from './song/hooks'
import type { RecordingKind } from '../store/recordings'
import { chordEvents, soundingShift } from '../store/chordFollow'
import { useChordFollow } from './song/useChordFollow'
import { useBackLayer } from '../native/backLayers'

type Panel = null | 'tom' | 'simplificar' | 'cor' | 'ritmo' | 'acordes' | 'notas' | 'gravar'

const LAST_SCROLL_SPEED_KEY = 'cifrasgroup:lastScrollSpeed'

export function SongView({
  song,
  onChange,
  onBack,
  onSaveToList,
  onRename,
  onNotesChange,
  onTagsChange,
  onRawChange,
  onUndoRawChange,
  onPracticeSession,
  customTunings,
  onSaveCustomTuning,
  onDeleteCustomTuning,
  siblings,
  onNavigate,
}: {
  song: Song
  onChange: (patch: Partial<SongSettings>) => void
  onBack: () => void
  onSaveToList: () => void
  onRename: (title: string, artist: string) => void
  onNotesChange: (notes: string) => void
  onTagsChange: (tags: string[]) => void
  /** edição do texto da cifra em si (letra e acordes originais) */
  onRawChange: (raw: string) => void
  /** desfaz a última edição do texto da cifra — só existe enquanto song.previousRaw estiver preenchido */
  onUndoRawChange: () => void
  /** chamado ao fim de uma sessão de prática (store/practiceClock.ts), com a duração em ms */
  onPracticeSession: (ms: number) => void
  /** afinações criadas pelo usuário — theory/tunings.ts só tem os presets fixos */
  customTunings: Tuning[]
  onSaveCustomTuning: (tuning: Tuning) => void
  onDeleteCustomTuning: (id: string) => void
  /** contexto de "setlist": em que lista e posição esta música foi aberta */
  siblings?: { listName: string; ids: string[]; index: number }
  onNavigate?: (id: string) => void
}) {
  const s = song.settings
  const [panel, setPanel] = useState<Panel>(null)
  // ficha aberta: acordes ORIGINAIS que ela edita. Guardar o símbolo exibido fazia a
  // segunda troca cair em outro acorde da música quando a primeira virava igual a ele
  const [inspecting, setInspecting] = useState<string[] | null>(null)
  // faixa de acordes deslizante: null = fechada; focus = símbolo em destaque
  const [chordStrip, setChordStrip] = useState<{ focus: string | null } | null>(null)
  // a velocidade é lembrada por música: se ela já abre rolando, o controle de pausar fica à vista
  const [scrollBarOpen, setScrollBarOpen] = useState(s.scrollSpeed > 0)
  // modo tocar: só a cifra e o controle de rolagem na tela
  const [playMode, setPlayMode] = useState(false)
  // rolagem inteligente: segue o acorde ouvido no microfone (só liga por botão)
  const [followOn, setFollowOn] = useState(false)
  const [level2JustOff, setLevel2JustOff] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [editingRaw, setEditingRaw] = useState(false)
  const [editSubTab, setEditSubTab] = useState<'texto' | 'marcar'>('texto')
  const [rawDraft, setRawDraft] = useState(song.raw)
  const [tunerOpen, setTunerOpen] = useState(false)
  // relativa ao tom original, para acompanhar a transposição
  const [manualAnalysisKey, setManualAnalysisKey] = useState<number | null>(null)
  const [recordMode, setRecordMode] = useState<RecordingKind>('audio')
  // tamanho do texto, tablatura e instrumento são preferências globais (aba
  // Configurações, ou os atalhos no cabeçalho das outras abas)
  const [display] = useDisplayDefaults()

  const scrollRef = useRef<HTMLDivElement>(null)
  const showToast = useToast()

  const dispatch = useSongSettings(s, onChange, () => {
    showToast('Nível 2 (acordes + tom) desligado: você mudou o tom manualmente.')
    // o toast some sozinho; o botão "Simplificar" pisca por mais tempo para
    // quem só perceber a mudança depois de o toast já ter sumido
    setLevel2JustOff(true)
    window.setTimeout(() => setLevel2JustOff(false), 5000)
  })

  // só os campos que buildView de fato usa — bpm, rolagem, fonte etc. mudam
  // a cada tecla/arraste e não deveriam refazer parse + ranking de tons
  const view = useMemo(
    () => buildView(song.raw, s),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [song.raw, s.simplifyLevel, s.threshold, s.paletteId, s.transpose, s.capo, s.overrides, s.manualChordTokens],
  )
  const rhythm = rhythmById(s.rhythmId)
  const metronome = useMetronome(rhythm, s.bpm, s.playPattern, s.playClick)
  const play = metronome.toggle
  const sections = useMemo(() => listSections(view.parsed), [view.parsed])
  const loop = useSectionLoop(scrollRef, showToast, sections)

  // rolagem sincronizada com o metrônomo: uma linha da cifra por compasso.
  // Depende de medir a linha renderizada, então refaz a medida quando muda o
  // que altera a altura da linha (texto, fonte, tablatura escondida, edição)
  const lineHeight = useCifraLineHeight(scrollRef, song.raw, display.fontSize, display.hideTabs, editingRaw)
  const beatsPerLine = Number(rhythm?.meter.split('/')[0]) || DEFAULT_BEATS_PER_LINE
  const syncedPxPerSecond = bpmScrollPxPerSecond(s.bpm, beatsPerLine, lineHeight ?? 0)
  // sem linha medida (cifra de uma linha só, ou ainda não renderizada) a
  // sincronia não tem como ser calculada: cai na velocidade manual
  const syncOn = s.scrollSyncBpm && syncedPxPerSecond > 0
  useAutoScroll(scrollRef, s.scrollSpeed <= 0 || followOn ? 0 : syncOn ? syncedPxPerSecond : manualScrollPxPerSecond(s.scrollSpeed))
  useSongShortcuts(play, dispatch)
  usePracticeTracking(song.id, metronome.running || followOn, onPracticeSession)
  // com a cifra aberta ninguém encosta no celular por minutos — sem isso a tela apaga
  useWakeLock(true)

  // o botão do rodapé abre/fecha o controle de rolagem; pausar sem fechar é o
  // play/pause de dentro do próprio controle
  const toggleScroll = () => {
    if (scrollBarOpen) {
      if (s.scrollSpeed > 0) localStorage.setItem(LAST_SCROLL_SPEED_KEY, String(s.scrollSpeed))
      dispatch({ type: 'setScrollSpeed', value: 0 })
      setFollowOn(false)
      setScrollBarOpen(false)
      return
    }
    const last = Number(localStorage.getItem(LAST_SCROLL_SPEED_KEY))
    dispatch({ type: 'setScrollSpeed', value: last > 0 ? last : 6 })
    setScrollBarOpen(true)
  }

  const enterPlayMode = () => {
    // o gravador flutuante fica: fechá-lo encerraria a gravação em andamento
    setPanel((p) => (p === 'gravar' ? p : null))
    setChordStrip(null)
    setInspecting(null)
    setEditingTitle(false)
    setPlayMode(true)
  }
  const exitPlayMode = () => {
    setPlayMode(false)
    // rolando, o controle continua à vista fora do modo tocar; parado, some
    setScrollBarOpen(s.scrollSpeed > 0 || followOn)
  }

  const startEditingRaw = () => {
    if (editingRaw) return // tocar de novo no lápis descartava o que já foi digitado
    setChordStrip(null)
    setRawDraft(song.raw)
    setEditSubTab('texto')
    setEditingRaw(true)
  }
  const saveEditingRaw = () => {
    onRawChange(rawDraft)
    setEditingRaw(false)
    // toda cifra editada é salva também como .txt na pasta do app em
    // Documentos — sem precisar de um botão de "baixar" à parte
    const savedText = viewToText(buildView(rawDraft, s), song.title, song.artist)
    void saveAppFile('cifras', `${song.title || 'cifra'}.txt`, savedText).then((res) => {
      showToast(res.savedToDevice ? 'Cifra atualizada e salva em Documentos/CifrasGroup.' : 'Cifra atualizada.')
    }).catch(() => showToast('Cifra atualizada no app, mas não consegui salvar a cópia em Documentos.'))
  }

  // voltar do Android: a música é a camada de baixo; o resto fecha na ordem inversa em que abriu
  useBackLayer(true, onBack)
  useBackLayer(playMode, exitPlayMode)
  useBackLayer(panel !== null, () => setPanel(null))
  useBackLayer(chordStrip !== null, () => setChordStrip(null))
  useBackLayer(inspecting !== null, () => setInspecting(null))
  useBackLayer(editingTitle, () => setEditingTitle(false))
  useBackLayer(editingRaw, () => {
    if (rawDraft !== song.raw && !window.confirm('Descartar as mudanças no texto da cifra?')) return
    setEditingRaw(false)
  })

  const restoreDefaults = () => {
    const before = cifraSnapshot(s)
    dispatch({ type: 'restoreDefaults' })
    showToast('Cifra de volta ao original.', { actionLabel: 'Desfazer', onAction: () => onChange(before) })
  }

  const mapSymbol = (orig: string) => view.map.get(orig) ?? orig
  const followEvents = useMemo(() => chordEvents(view.parsed.lines, mapSymbol), [view.parsed, view.map])
  const follow = useChordFollow(scrollRef, followEvents, soundingShift(view.capo, tuningById(s.tuning, customTunings).strings), followOn && !editingRaw)
  const openChordSheet = (displayed: string) => setInspecting([...view.map.entries()].filter(([, v]) => v === displayed).map(([orig]) => orig))
  const inspect = inspecting?.length ? mapSymbol(inspecting[0]) : null
  // símbolos exibidos que vieram de uma troca manual (para destacar nos grids)
  const overriddenSymbols = useMemo(
    () => new Set(Object.keys(s.overrides).map((orig) => view.map.get(orig)).filter((x): x is string => !!x)),
    [s.overrides, view.map],
  )

  // análise funcional: numeral romano de cada acorde relativo a uma tônica —
  // por padrão a tônica mais provável da versão exibida, mas o usuário pode trocar
  const displayedSeq = useMemo(() => chordSequence(view.parsed).map(mapSymbol), [view.parsed, view.map])
  const guessedAnalysisKey = useMemo(() => guessKeyFromSymbols(displayedSeq) ?? 0, [displayedSeq])
  const analysisKeyPc = manualAnalysisKey === null ? guessedAnalysisKey : (((manualAnalysisKey + view.effectiveTranspose) % 12) + 12) % 12

  // tom e "emoção" originais — só usados pra rotular a barra de ferramentas
  // quando nada foi mudado à mão (transpose 0 / paleta "original"); sempre a
  // partir dos acordes tal como vieram na cifra, nunca da versão exibida
  const originalSeq = useMemo(() => chordSequence(view.parsed), [view.parsed])
  const detectedKey = useMemo(() => guessKeyModeFromSymbols(originalSeq), [originalSeq])
  // tom exibido depois de transpor — mostra o nome do tom em si (ex.: "D#m"),
  // não o deslocamento em semitons ("+1"), que não diz nada sem o tom original de cabeça
  const transposedKey = useMemo(() => guessKeyModeFromSymbols(displayedSeq), [displayedSeq])
  const guessedPaletteId = useMemo(() => {
    const counts = new Map<string, number>()
    for (const sym of originalSeq) counts.set(sym, (counts.get(sym) ?? 0) + 1)
    return guessPaletteFromSymbols([...counts.entries()].map(([symbol, count]) => ({ symbol, count })))
  }, [originalSeq])

  const togglePanel = (p: Panel) => setPanel(panel === p ? null : p)
  const tuning = tuningById(s.tuning, customTunings)

  // um botão só abre/fecha o gravador; a escolha de modo (áudio/vídeo) mora
  // dentro do próprio gravador flutuante, não duplicada como dois botões aqui
  const toggleRecorder = () => setPanel((p) => (p === 'gravar' ? null : 'gravar'))

  // tocar num acorde da letra abre a faixa de acordes (e destaca o tocado);
  // a ficha completa fica a um toque, a partir da faixa
  const onChordInText = (displayed: string) => setChordStrip({ focus: displayed })

  return (
    <div className={`flex flex-col h-full${playMode ? ' pt-[env(safe-area-inset-top)]' : ''}`}>
      {!playMode && <header className="songhead">
        <button className="icon" onClick={onBack} aria-label="Voltar"><ArrowLeftIcon /></button>
        {editingTitle ? (
          <EditTitle
            title={song.title}
            artist={song.artist}
            onDone={(title, artist) => { onRename(title, artist); setEditingTitle(false) }}
          />
        ) : (
          <button className="songhead-title" onClick={() => setEditingTitle(true)} aria-label="Editar título e artista">
            <strong>{song.title}</strong>
            <span>{song.artist || '—'}</span>
          </button>
        )}
        <button className="icon" onClick={onSaveToList} aria-label="Salvar em lista"><PlusIcon /></button>
        <button
          className={`icon${editingRaw ? ' active' : ''}`}
          onClick={startEditingRaw}
          aria-label="Editar texto da cifra"
          title="Editar o texto da cifra (letra e acordes)"
        >
          <PencilIcon />
        </button>
        {song.previousRaw !== undefined && (
          <button
            className="icon"
            onClick={onUndoRawChange}
            aria-label="Desfazer última edição do texto da cifra"
            title="Desfazer última edição do texto da cifra"
          >
            <ArrowUturnLeftIcon />
          </button>
        )}
        <button
          className={`icon${panel === 'acordes' ? ' active' : ''}`}
          onClick={() => togglePanel('acordes')}
          aria-label="Acordes"
          title="Acordes (afinação, conferência, voz)"
        >
          <Squares2X2Icon />
        </button>
        {!editingRaw && (
          <button className="icon" onClick={enterPlayMode} aria-label="Modo tocar" title="Modo tocar: só a cifra e a rolagem">
            <ArrowsPointingOutIcon />
          </button>
        )}
      </header>}

      {!playMode && <nav className="toolbar">
        <ToolButton active={panel === 'tom'} onClick={() => togglePanel('tom')} label="Tom" value={
          view.effectiveTranspose === 0
            ? (detectedKey ? keyName(detectedKey.pc, detectedKey.minor) : 'Original')
            : (transposedKey ? keyName(transposedKey.pc, transposedKey.minor) : (view.effectiveTranspose > 0 ? '+' : '') + view.effectiveTranspose)
        } />
        <ToolButton active={panel === 'simplificar'} onClick={() => togglePanel('simplificar')} label="Nível" value={String(s.simplifyLevel)} flash={level2JustOff} />
        <ToolButton active={panel === 'cor'} onClick={() => togglePanel('cor')} label="Emoção" value={
          PALETTES.find((p) => p.id === (s.paletteId === 'original' ? guessedPaletteId : s.paletteId))?.name ?? 'Original'
        } />
        <ToolButton active={panel === 'ritmo'} onClick={() => togglePanel('ritmo')} label="Ritmo" value={rhythm?.name ?? 'Nenhum'} />
        {cifraChanged(s) && <ToolButton active={false} onClick={restoreDefaults} label="Cifra" value="Restaurar" />}
      </nav>}

      {chordStrip && (
        <ChordStrip
          chords={view.displayedChords}
          instrument={display.instrument}
          tuning={tuning}
          focus={chordStrip.focus}
          overridden={overriddenSymbols}
          preferredVoicings={s.preferredVoicings}
          onSelect={(symbol) => { setChordStrip({ focus: symbol }); openChordSheet(symbol) }}
          onClose={() => setChordStrip(null)}
        />
      )}

      {panel && panel !== 'notas' && panel !== 'gravar' && (
        <div className="sheet-backdrop" onClick={() => setPanel(null)}>
          <div className="sheet panel-sheet" onClick={(e) => e.stopPropagation()}>
            <button className="icon panel-sheet-close" onClick={() => setPanel(null)} aria-label="Fechar painel"><XMarkIcon /></button>
            {panel === 'tom' && (
              <KeyPanel
                s={s}
                view={view}
                dispatch={dispatch}
                analysisKeyPc={analysisKeyPc}
                guessedAnalysisKey={guessedAnalysisKey}
                soundShift={soundingShift(view.capo, tuning.strings)}
                onAnalysisKey={(pc) => setManualAnalysisKey(pc === null ? null : pc - view.effectiveTranspose)}
              />
            )}
            {panel === 'simplificar' && <SimplifyPanel s={s} view={view} dispatch={dispatch} mapSymbol={mapSymbol} />}
            {panel === 'cor' && <PalettePanel s={s} view={view} dispatch={dispatch} />}
            {panel === 'ritmo' && <RhythmPanel s={s} rhythm={rhythm} dispatch={dispatch} metronome={metronome} onPlay={play} />}
            {panel === 'acordes' && (
              <ChordsPanel
                s={s}
                view={view}
                dispatch={dispatch}
                customTunings={customTunings}
                onSaveCustomTuning={onSaveCustomTuning}
                onDeleteCustomTuning={onDeleteCustomTuning}
                overriddenSymbols={overriddenSymbols}
                onInspect={openChordSheet}
                onOpenTuner={() => setTunerOpen(true)}
                onRestoreAllOverrides={() => {
                  dispatch({ type: 'clearAllOverrides' })
                  showToast('Todos os acordes trocados manualmente foram restaurados.')
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* notas e tags: popup centralizado (não a folha do rodapé usada pelos outros painéis) */}
      {panel === 'notas' && (
        <div className="sheet-backdrop centered-backdrop" onClick={() => setPanel(null)}>
          <div className="sheet centered-sheet" onClick={(e) => e.stopPropagation()}>
            <button className="icon panel-sheet-close" onClick={() => setPanel(null)} aria-label="Fechar painel"><XMarkIcon /></button>
            <NotesPanel song={song} onNotesChange={onNotesChange} onTagsChange={onTagsChange} />
          </div>
        </div>
      )}

      {view.capo > 0 && !playMode && (
        <div className="bg-[color-mix(in_srgb,var(--accent)_16%,var(--bg2))] border-b border-line py-1 px-[.7rem] text-[.75rem]">
          Capotraste na {view.capo}ª casa
        </div>
      )}

      {siblings && onNavigate && !playMode && (
        <div className="flex items-center justify-center gap-2 bg-bg2 border-b border-line py-[.15rem] px-[.4rem] [&_.icon:disabled]:opacity-30">
          <button
            className="icon"
            disabled={siblings.index === 0}
            onClick={() => onNavigate(siblings.ids[siblings.index - 1])}
            aria-label="Música anterior da lista"
          >
            <ChevronLeftIcon />
          </button>
          <span className="text-[.75rem] text-dim flex-1 text-center">{siblings.listName} · {siblings.index + 1}/{siblings.ids.length}</span>
          <button
            className="icon"
            disabled={siblings.index === siblings.ids.length - 1}
            onClick={() => onNavigate(siblings.ids[siblings.index + 1])}
            aria-label="Próxima música da lista"
          >
            <ChevronRightIcon />
          </button>
        </div>
      )}

      {sections.length >= 2 && !editingRaw && !playMode && (
        <SectionChips
          sections={sections}
          loopStart={loop.active ? loop.startLine : null}
          onJump={(sec) => { if (scrollRef.current) scrollToLine(scrollRef.current, sec.start) }}
          onLoop={(sec) => {
            if (loop.active && loop.startLine === sec.start) { loop.toggle(); showToast(`Loop de ${sec.label} desligado.`); return }
            loop.loopRange(sec.start, sec.end)
            showToast(`Repetindo ${sec.label}.`)
          }}
          onHint={showToast}
        />
      )}

      <div className="relative flex-1 min-h-0 flex">
        <div
          className="flex-1 overflow-y-auto p-[.8rem_1rem_6rem] [scroll-behavior:auto] max-[620px]:p-[.7rem_.8rem_2rem] max-[620px]:overflow-x-auto"
          ref={scrollRef}
        >
          {editingRaw ? (
            <>
              <div className="flex gap-2 mb-3">
                <button className={`chip${editSubTab === 'texto' ? ' on' : ''}`} onClick={() => setEditSubTab('texto')}>Texto</button>
                <button className={`chip${editSubTab === 'marcar' ? ' on' : ''}`} onClick={() => setEditSubTab('marcar')}>Marcar acordes</button>
              </div>
              {editSubTab === 'texto' ? (
                <textarea
                  className="mono w-full h-full min-h-full resize-none border-0 outline-none bg-transparent text-fg leading-[1.5] whitespace-pre [overflow-wrap:normal]"
                  aria-label="Texto da cifra"
                  value={rawDraft}
                  spellCheck={false}
                  autoFocus
                  style={{ fontSize: `${display.fontSize}px` }}
                  onChange={(e) => setRawDraft(e.target.value)}
                />
              ) : (
                <ChordMarker
                  raw={rawDraft}
                  manualChordTokens={new Set(s.manualChordTokens)}
                  onToggle={(token) => dispatch({ type: 'toggleManualChordToken', token })}
                />
              )}
            </>
          ) : (
            <>
              <CifraText
                parsed={view.parsed}
                map={mapSymbol}
                fontSize={display.fontSize}
                hideTabs={display.hideTabs}
                highlight={chordStrip ? chordStrip.focus : null}
                onChordClick={(_, displayed) => onChordInText(displayed)}
                transposed={view.effectiveTranspose !== 0}
              />
              <div className="mt-8 text-[.75rem] text-dim">
                {song.source && <a href={song.source} target="_blank" rel="noreferrer">fonte original</a>}
              </div>
              {/* sem esta folga, a última seção nunca sobe até o topo e o loop dela não voltava */}
              {loop.active && <div className="h-screen" aria-hidden="true" />}
            </>
          )}
        </div>

        {!editingRaw && inspecting && inspect && (
          <ChordSheet
            key={inspect}
            symbol={inspect}
            instrument={display.instrument}
            threshold={s.threshold}
            tuning={tuning}
            isOverridden={inspecting.some((orig) => orig in s.overrides)}
            preferredFingerprint={s.preferredVoicings[inspect]}
            onPick={(newSym) => {
              // fica aberto (não fecha) para dar pra comparar mais de uma opção;
              // segue mostrando o acorde recém-escolhido, não mais o antigo
              dispatch({ type: 'overrideChords', originals: inspecting, symbol: view.move(newSym, -view.effectiveTranspose) })
            }}
            onReset={() => {
              dispatch({ type: 'clearOverrides', originals: inspecting })
              setInspecting(null)
            }}
            onPreferVoicing={(fingerprint) => dispatch({ type: 'setPreferredVoicing', symbol: inspect, fingerprint })}
            onClose={() => setInspecting(null)}
          />
        )}
      </div>

      {(scrollBarOpen || playMode) && !editingRaw && (
        <StripBar last={playMode}>
          <TransportButton
            size={playMode ? 'md' : 'sm'}
            onClick={() => dispatch({ type: 'setScrollSpeed', value: s.scrollSpeed > 0 ? 0 : Number(localStorage.getItem(LAST_SCROLL_SPEED_KEY)) || 6 })}
            label={s.scrollSpeed > 0 ? 'Pausar rolagem automática' : 'Retomar rolagem automática'}
          >
            {s.scrollSpeed > 0 ? <PauseIcon /> : <PlayIcon />}
          </TransportButton>
          {!playMode && <><TransportButton
            size="sm"
            active={loop.active}
            onClick={loop.toggle}
            label={loop.active ? 'Desativar loop do trecho' : 'Repetir em loop o trecho selecionado ou a seção no topo da tela'}
            title={loop.active ? 'Loop ativo — toque para desativar' : 'Repetir em loop: o trecho selecionado, ou a seção no topo da tela'}
          >
            <ArrowPathIcon />
          </TransportButton>
          <TransportButton
            size="sm"
            active={s.scrollSyncBpm}
            onClick={() => dispatch({ type: 'toggleScrollSyncBpm' })}
            label={s.scrollSyncBpm ? 'Voltar à velocidade manual de rolagem' : 'Rolar no andamento do metrônomo'}
            title={s.scrollSyncBpm ? 'Rolando no andamento: uma linha por compasso' : 'Rolar no andamento do metrônomo (uma linha por compasso)'}
          >
            <ClockIcon />
          </TransportButton>
          <TransportButton
            size="sm"
            active={followOn}
            onClick={() => {
              if (!followOn) dispatch({ type: 'setScrollSpeed', value: 0 })
              setFollowOn(!followOn)
            }}
            label={followOn ? 'Parar a rolagem inteligente (desliga o microfone)' : 'Rolagem inteligente: a cifra segue os acordes que você toca (usa o microfone)'}
            title={followOn ? 'Escutando — toque para parar' : 'Rolagem inteligente: segue os acordes que você toca'}
          >
            <SparklesIcon />
          </TransportButton></>}
          {followOn ? (
            <span className="flex-1 min-w-0 text-[.72rem] text-dim overflow-hidden text-ellipsis whitespace-nowrap" aria-live="polite">
              {follow.status === 'denied' ? 'sem acesso ao microfone'
                : follow.status === 'unsupported' ? 'microfone indisponível neste aparelho'
                : follow.status === 'starting' ? 'ligando o microfone…'
                : follow.heard ? <>ouvindo · <strong className="text-fg font-mono">{follow.heard}</strong></>
                : 'ouvindo — toque os acordes da cifra'}
            </span>
          ) : s.scrollSyncBpm ? (
            <span className="flex-1 min-w-0 text-[.72rem] text-dim overflow-hidden text-ellipsis whitespace-nowrap">
              {syncOn
                ? `${s.bpm} bpm · uma linha a cada ${beatsPerLine} tempos`
                : 'sem linhas suficientes para medir o compasso — usando a velocidade manual'}
            </span>
          ) : (
            <>
              <span className="text-[.95rem] leading-none opacity-75" aria-hidden="true">🐢</span>
              <input
                className="flex-1 min-w-0 accent-accent max-[620px]:min-h-8"
                type="range"
                min={0}
                max={SCROLL_MAX}
                step={1}
                value={s.scrollSpeed}
                aria-label="Velocidade da rolagem automática"
                onChange={(e) => {
                  const value = Number(e.target.value)
                  if (value > 0) localStorage.setItem(LAST_SCROLL_SPEED_KEY, String(value))
                  dispatch({ type: 'setScrollSpeed', value })
                }}
              />
              <span className="text-[.95rem] leading-none opacity-75" aria-hidden="true">🐇</span>
            </>
          )}
          {playMode ? (
            <TransportButton onClick={exitPlayMode} label="Sair do modo tocar">
              <ArrowsPointingInIcon />
            </TransportButton>
          ) : (
            <TransportButton
              size="sm"
              onClick={() => { dispatch({ type: 'setScrollSpeed', value: 0 }); setFollowOn(false); setScrollBarOpen(false) }}
              label="Fechar controle de rolagem"
            >
              <XMarkIcon />
            </TransportButton>
          )}
        </StripBar>
      )}

      {rhythm && metronome.running && !editingRaw && !playMode && (
        <StripBar>
          <button
            className={`icon${s.playPattern ? ' active' : ''}`}
            onClick={() => dispatch({ type: 'togglePattern' })}
            aria-label={s.playPattern ? 'Não tocar a batida por cima do metrônomo' : 'Tocar a batida por cima do metrônomo'}
            title={s.playPattern ? 'Batida tocando — toque para silenciar' : 'Tocar a batida por cima do metrônomo'}
          >
            <MusicalNoteIcon />
          </button>
          <span className="flex-none text-[.72rem] text-dim max-w-[90px] overflow-hidden text-ellipsis whitespace-nowrap">{rhythm.name}</span>
          <div className="flex-1 min-w-0 overflow-hidden">
            <RhythmGrid rhythm={rhythm} activeStep={metronome.step} />
          </div>
        </StripBar>
      )}

      {/* barra de transporte: fica no rodapé, ao alcance do polegar — durante a
          edição da cifra vira só os botões de cancelar/salvar */}
      {editingRaw ? (
        <BottomBar>
          <button className="btn wide ghost !flex-1 !text-center !mb-0" onClick={() => setEditingRaw(false)}>cancelar</button>
          <button className="btn wide primary !flex-1 !text-center !mb-0" onClick={saveEditingRaw}>salvar</button>
        </BottomBar>
      ) : !playMode && (
        <BottomBar>
          <TransportButton
            size="lg"
            filled={metronome.running}
            onClick={play}
            label={metronome.running ? 'Parar' : 'Tocar (batida e/ou metrônomo)'}
          >
            {metronome.running ? <StopIcon /> : <PlayIcon />}
          </TransportButton>
          <div className="flex items-center gap-1 flex-none max-[620px]:gap-[.2rem]">
            <button
              className="flex-none bg-none border-0 text-left flex flex-col leading-[1.15] p-[.2rem_.15rem] min-h-[52px] justify-center max-[620px]:py-[.2rem] max-[620px]:px-0 [&>*:first-child>strong]:text-[1.1rem] max-[620px]:[&>*:first-child>strong]:text-base [&>*]:text-[.7rem] [&>*]:text-dim [&>*]:max-w-[100px] [&>*]:overflow-hidden [&>*]:text-ellipsis [&>*]:whitespace-nowrap max-[620px]:[&>*]:max-w-[62px] max-[620px]:[&>*]:text-[.64rem]"
              onClick={() => togglePanel('ritmo')}
              aria-label="Abrir painel de ritmo"
            >
              <span><strong>{s.bpm}</strong> bpm</span>
              <span>{rhythm ? rhythm.name : 'só pulso'}</span>
            </button>
            <TransportButton size="sm" onClick={() => dispatch({ type: 'bpmBy', delta: -1 })} label="Diminuir 1 bpm">
              <MinusIcon />
            </TransportButton>
            <TransportButton size="sm" onClick={() => dispatch({ type: 'bpmBy', delta: 1 })} label="Aumentar 1 bpm">
              <PlusIcon />
            </TransportButton>
          </div>
          <div className="flex items-center gap-3.5 flex-none max-[620px]:gap-[.55rem]">
            <TransportButton
              active={panel === 'gravar'}
              onClick={toggleRecorder}
              label="Gravar"
            >
              {recordMode === 'video' ? <VideoCameraIcon /> : <MicrophoneIcon />}
            </TransportButton>
            <TransportButton active={panel === 'notas'} onClick={() => togglePanel('notas')} label="Notas">
              <PencilSquareIcon />
            </TransportButton>
            <TransportButton active={s.scrollSpeed > 0 || followOn} onClick={toggleScroll} label="Rolagem automática">
              {s.scrollSpeed > 0 || followOn ? <PauseIcon /> : <ArrowDownIcon />}
            </TransportButton>
          </div>
        </BottomBar>
      )}

      {panel === 'gravar' && !editingRaw && (
        <Recorder songId={song.id} songTitle={song.title} mode={recordMode} onModeChange={setRecordMode} />
      )}

      {tunerOpen && <Tuner onClose={() => setTunerOpen(false)} tuning={tuning} />}
    </div>
  )
}

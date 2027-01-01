/**
 * Uma linha de gravação, usada tanto no popup flutuante do gravador
 * (song/RecordingRow dentro de Recorder.tsx) quanto na aba "Gravações" —
 * colapsada mostra só data/duração/tamanho; expandida ganha um player com
 * barra de progresso própria e a linha de ações (camadas, destaque, baixar,
 * apagar).
 */
import { useEffect, useRef, useState } from 'react'
import { ArrowDownTrayIcon, BookmarkIcon, PauseIcon, PencilIcon, PlayIcon, Square3Stack3DIcon, TrashIcon } from '@heroicons/react/24/outline'
import { saveAppFile } from '../../native/fileStorage'
import { formatBytes, type Recording } from '../../store/recordings'
import { useToast } from '../Toast'
import { recordingFilename } from './recordingFile'

function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return `${m}:${String(sec).padStart(2, '0')}`
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function RecordingRow({ recording, songTitle, expanded, onToggleExpand, onRename, onTogglePin, onDelete, layerable, layered, onToggleLayer, showSong }: {
  recording: Recording
  /** nome da música — usado para nomear o arquivo salvo em Documentos */
  songTitle: string
  expanded: boolean
  onToggleExpand: () => void
  onRename: (title: string) => void
  onTogglePin: () => void
  onDelete: () => void
  /** só gravações de áudio podem ser tocadas junto de uma nova captura */
  layerable?: boolean
  layered?: boolean
  onToggleLayer?: () => void
  /** rótulo extra (nome da música) — usado na aba "Gravações", que junta várias músicas */
  showSong?: string
}) {
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState(recording.title ?? '')
  const [playing, setPlaying] = useState(false)
  const [currentMs, setCurrentMs] = useState(0)
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null)
  const urlRef = useRef<string | null>(null)
  if (!urlRef.current) urlRef.current = URL.createObjectURL(recording.blob)
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  useEffect(() => {
    if (!expanded) { setPlaying(false); mediaRef.current?.pause() }
  }, [expanded])

  const label = recording.title || formatDate(recording.createdAt)
  const showToast = useToast()

  const togglePlay = () => {
    const el = mediaRef.current
    if (!el) return
    if (el.paused) { void el.play(); setPlaying(true) } else { el.pause(); setPlaying(false) }
  }

  const commitRename = () => {
    onRename(draft)
    setRenaming(false)
  }

  const download = () => {
    const filename = recordingFilename(songTitle, label.replace(/[/\\]/g, '-'), recording.createdAt, recording.blob.type, recording.kind)
    void saveAppFile(recording.kind === 'video' ? 'videos' : 'audios', filename, recording.blob).then((res) => {
      showToast(res.savedToDevice ? 'Gravação salva em Documentos/CifrasGroup.' : 'Gravação baixada.')
    }).catch(() => showToast('Não consegui salvar a gravação.'))
  }

  const rowBase = 'bg-bg3 border rounded-[9px] p-[.5rem_.6rem] text-left w-full'

  if (!expanded) {
    return (
      <button
        className={`${rowBase} flex items-center gap-2 ${recording.pinned ? 'border-accent2' : 'border-line'}`}
        onClick={onToggleExpand}
      >
        <span className="flex flex-col gap-[.1rem] bg-none border-0 p-0 text-left text-inherit font-inherit flex-1 min-w-0 [&>strong]:text-[.82rem] [&>strong]:overflow-hidden [&>strong]:text-ellipsis [&>strong]:whitespace-nowrap">
          <strong>{label}</strong>
          <span className="hint small">
            {showSong && <>{showSong} · </>}
            {formatDuration(recording.durationMs)} - {formatBytes(recording.blob.size)}
          </span>
        </span>
        {recording.pinned && <BookmarkIcon className="w-3.5 h-3.5 text-accent2 flex-shrink-0" fill="currentColor" />}
      </button>
    )
  }

  return (
    <div className={`${rowBase} border-line flex flex-col gap-[.4rem]`}>
      <div className="flex items-center gap-[.4rem]">
        {renaming ? (
          <input
            className="flex-1 min-w-0 bg-bg2 border border-accent rounded-md text-fg p-[.3rem_.5rem] text-[.82rem]"
            autoFocus
            value={draft}
            placeholder={formatDate(recording.createdAt)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(false) }}
            onBlur={commitRename}
          />
        ) : (
          <button
            className="flex flex-col gap-[.1rem] bg-none border-0 p-0 text-left text-inherit font-inherit flex-1 min-w-0 [&>strong]:text-[.82rem] [&>strong]:overflow-hidden [&>strong]:text-ellipsis [&>strong]:whitespace-nowrap"
            onClick={onToggleExpand}
          >
            <strong>{label}</strong>
            <span className="hint small">{showSong && <>{showSong} · </>}{formatDate(recording.createdAt)}</span>
          </button>
        )}
        <button className="icon small" aria-label="Renomear gravação" onClick={() => { setDraft(recording.title ?? ''); setRenaming(true) }}>
          <PencilIcon />
        </button>
      </div>

      {recording.kind === 'video' ? (
        <video
          ref={mediaRef as React.RefObject<HTMLVideoElement>}
          src={urlRef.current}
          className="w-full max-h-[200px] rounded-lg bg-black"
          playsInline
          onTimeUpdate={(e) => setCurrentMs(e.currentTarget.currentTime * 1000)}
          onEnded={() => setPlaying(false)}
        />
      ) : (
        <audio ref={mediaRef as React.RefObject<HTMLAudioElement>} src={urlRef.current}
          onTimeUpdate={(e) => setCurrentMs(e.currentTarget.currentTime * 1000)} onEnded={() => setPlaying(false)} />
      )}

      <div className="flex items-center gap-[.4rem]">
        <button className="icon" onClick={togglePlay} aria-label={playing ? 'Pausar' : 'Tocar'}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <input
          className="flex-1 min-w-0 accent-accent"
          type="range"
          min={0}
          max={recording.durationMs}
          step={100}
          value={Math.min(currentMs, recording.durationMs)}
          aria-label="Posição da gravação"
          onChange={(e) => {
            const ms = Number(e.target.value)
            if (mediaRef.current) mediaRef.current.currentTime = ms / 1000
            setCurrentMs(ms)
          }}
        />
        <span className="hint small min-w-[34px] text-right">{formatDuration(currentMs)}</span>
      </div>

      <div className="flex justify-end gap-[.15rem] [&_.icon.small.active]:text-accent2">
        {layerable && (
          <button
            className={`icon small${layered ? ' active' : ''}`}
            aria-label={layered ? 'Não tocar junto na próxima gravação' : 'Tocar junto na próxima gravação'}
            title="Tocar junto na próxima gravação"
            onClick={onToggleLayer}
          >
            <Square3Stack3DIcon />
          </button>
        )}
        <button
          className={`icon small${recording.pinned ? ' active' : ''}`}
          aria-label={recording.pinned ? 'Remover destaque' : 'Destacar'}
          title={recording.pinned ? 'Guardada em destaque' : 'Destacar'}
          onClick={onTogglePin}
        >
          <BookmarkIcon fill={recording.pinned ? 'currentColor' : 'none'} />
        </button>
        <button className="icon small" aria-label="Baixar gravação" title="Baixar" onClick={download}>
          <ArrowDownTrayIcon />
        </button>
        <button className="icon small danger" aria-label="Apagar gravação" onClick={onDelete}>
          <TrashIcon />
        </button>
      </div>
    </div>
  )
}

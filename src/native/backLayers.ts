/**
 * Botão/gesto voltar do Android: fecha o que estiver por cima da tela, um por
 * toque, na ordem em que abriu; sem nada aberto, volta para a aba Início e só
 * então sai do app.
 *
 * Sem ouvinte registrado o plugin @capacitor/app engole o gesto (o app não usa
 * o histórico do WebView), então nada acontecia. Todo painel, folha ou modo novo
 * que cobre a tela registra a própria camada com `useBackLayer`.
 */
import { useEffect, useRef } from 'react'
import { App as NativeApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

interface Layer { close: () => void }

const layers: Layer[] = []

/** Empilha uma camada; devolve a função que a retira. */
export function pushLayer(close: () => void): () => void {
  const layer: Layer = { close }
  layers.push(layer)
  return () => {
    const i = layers.indexOf(layer)
    if (i >= 0) layers.splice(i, 1)
  }
}

/** Fecha a camada do topo. Devolve false se não havia nenhuma. */
export function closeTopLayer(): boolean {
  const top = layers[layers.length - 1]
  if (!top) return false
  top.close()
  return true
}

/** Enquanto `active`, o voltar chama `close` (a camada aberta por último vem primeiro). */
export function useBackLayer(active: boolean, close: () => void): void {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => (active ? pushLayer(() => closeRef.current()) : undefined), [active])
}

/** Liga o voltar do sistema. `onRoot` roda quando não há camada; devolve false para sair do app. */
export function useAndroidBack(onRoot: () => boolean): void {
  const rootRef = useRef(onRoot)
  rootRef.current = onRoot
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const handle = NativeApp.addListener('backButton', () => {
      if (!closeTopLayer() && !rootRef.current()) void NativeApp.exitApp()
    })
    return () => { void handle.then((h) => h.remove()) }
  }, [])
}

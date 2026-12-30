/**
 * Tela de recuperação: um erro de desenho mostra o que houve e como seguir, em
 * vez de deixar a tela em branco. "Tentar de novo" remonta o app a partir da
 * biblioteca, o que também tira da tela a música que causou o erro.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react'

export class ErrorScreen extends Component<{ children: ReactNode }, { error: Error | null; copied: boolean }> {
  state = { error: null as Error | null, copied: false }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)), copied: false }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    const { error, copied } = this.state
    if (!error) return this.props.children
    const copy = () => {
      void navigator.clipboard?.writeText(`${error.message}\n\n${error.stack ?? ''}`).then(() => this.setState({ copied: true }), () => {})
    }
    return (
      <div role="alert" className="min-h-full grid place-content-center justify-items-center gap-3 p-6 text-center">
        <h2 className="m-0">Algo deu errado nesta tela.</h2>
        <p className="hint m-0 max-w-[34ch] break-words">{error.message}</p>
        <p className="hint small m-0">Suas músicas continuam salvas no aparelho.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn primary" onClick={() => this.setState({ error: null })}>tentar de novo</button>
          <button className="btn" onClick={() => location.reload()}>recarregar</button>
          <button className="btn ghost" onClick={copy}>{copied ? 'erro copiado' : 'copiar erro'}</button>
        </div>
      </div>
    )
  }
}

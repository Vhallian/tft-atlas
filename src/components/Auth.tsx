import { ClientResponseError } from 'pocketbase'
import { useEffect, useState } from 'react'
import { displayName, type Cloud } from '../lib/cloud'
import { pb } from '../lib/pb'
import { Modal, useToast } from './common'

const PROVIDER_LABEL: Record<string, string> = {
  discord: 'Discord',
  google: 'Google',
  github: 'GitHub',
  twitch: 'Twitch',
  twitter: 'X / Twitter',
}

/** PocketBase pide al menos 8 caracteres */
const MIN_PASSWORD = 8

export function AuthButton({ cloud }: { cloud: Cloud }) {
  const [open, setOpen] = useState(false)
  if (!cloud.enabled || !cloud.ready) return null
  return (
    <>
      {cloud.user ? (
        <button className="btn sm user-btn" onClick={() => setOpen(true)} title="Tu cuenta">
          <span className="avatar">{displayName(cloud.user).slice(0, 1).toUpperCase()}</span>
          <span className="user-name">{displayName(cloud.user)}</span>
        </button>
      ) : (
        <button className="btn sm primary" onClick={() => setOpen(true)}>
          Iniciar sesión
        </button>
      )}
      {open && (cloud.user ? <AccountModal cloud={cloud} onClose={() => setOpen(false)} /> : <LoginModal onClose={() => setOpen(false)} />)}
    </>
  )
}

export function LoginModal({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  // Proveedores activados en el servidor (p. ej. Discord)
  const [providers, setProviders] = useState<string[]>([])
  useEffect(() => {
    pb?.collection('users')
      .listAuthMethods()
      .then((m) => setProviders(m.oauth2.enabled ? m.oauth2.providers.map((p) => p.name) : []))
      .catch(() => {})
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!pb) return
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'up') {
        await pb.collection('users').create({ email, password, passwordConfirm: password })
        await pb.collection('users').authWithPassword(email, password)
        toast('Cuenta creada')
      } else {
        await pb.collection('users').authWithPassword(email, password)
        toast('Sesión iniciada')
      }
      onClose()
    } catch (err) {
      setMsg({ kind: 'err', text: translate(err) })
    } finally {
      setBusy(false)
    }
  }

  async function oauth(provider: string) {
    if (!pb) return
    setMsg(null)
    try {
      // abre una ventana del proveedor; hay que llamarlo directamente desde el clic
      await pb.collection('users').authWithOAuth2({ provider })
      toast('Sesión iniciada')
      onClose()
    } catch (err) {
      if (!(err instanceof ClientResponseError && err.isAbort)) setMsg({ kind: 'err', text: translate(err) })
    }
  }

  return (
    <Modal title={mode === 'up' ? 'Crear cuenta' : 'Iniciar sesión'} onClose={onClose}>
      <div className="auth">
        <p className="small muted">Guarda tus composiciones en la nube y publícalas para la comunidad.</p>
        {providers.length > 0 && (
          <>
            <div className="oauth">
              {providers.map((p) => (
                <button key={p} className={`btn block oauth-${p}`} onClick={() => oauth(p)}>
                  Continuar con {PROVIDER_LABEL[p] ?? p}
                </button>
              ))}
            </div>
            <div className="auth-sep">
              <span>o con tu email</span>
            </div>
          </>
        )}
        <form onSubmit={submit} className="auth-form">
          <input
            className="input"
            type="email"
            required
            autoComplete="email"
            placeholder="tu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="input"
            type="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            placeholder={`Contraseña (mín. ${MIN_PASSWORD} caracteres)`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {msg && <p className={`auth-msg ${msg.kind}`}>{msg.text}</p>}
          <button className="btn primary block" disabled={busy}>
            {busy ? '…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}
          </button>
        </form>
        <div className="auth-links small">
          {mode !== 'in' && (
            <button className="link" onClick={() => (setMode('in'), setMsg(null))}>
              Ya tengo cuenta
            </button>
          )}
          {mode !== 'up' && (
            <button className="link" onClick={() => (setMode('up'), setMsg(null))}>
              Crear una cuenta
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

function AccountModal({ cloud, onClose }: { cloud: Cloud; onClose: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(displayName(cloud.user))
  const [oldPassword, setOldPassword] = useState('')
  const [password, setPassword] = useState('')
  const pub = cloud.comps.filter((c) => c.cloud?.isPublic).length
  return (
    <Modal title="Tu cuenta" onClose={onClose}>
      <div className="auth">
        <p className="small muted">
          {cloud.user?.email} · {cloud.comps.length} composiciones ({pub} públicas)
        </p>
        <label className="lbl">Nombre visible en la comunidad</label>
        <div className="row">
          <input className="input grow" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <button
            className="btn"
            disabled={!name.trim() || name === displayName(cloud.user)}
            onClick={async () => {
              await cloud.renameAuthor(name)
              toast('Nombre actualizado')
            }}
          >
            Guardar
          </button>
        </div>
        <label className="lbl">Cambiar contraseña</label>
        <p className="small muted">Si entras con Discord no necesitas contraseña.</p>
        <input
          className="input"
          type="password"
          autoComplete="current-password"
          placeholder="Contraseña actual"
          value={oldPassword}
          onChange={(e) => setOldPassword(e.target.value)}
        />
        <div className="row">
          <input
            className="input grow"
            type="password"
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            placeholder="Nueva contraseña"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            className="btn"
            disabled={!oldPassword || password.length < MIN_PASSWORD || !cloud.user}
            onClick={async () => {
              if (!pb || !cloud.user) return
              const email = String(cloud.user.email ?? '')
              try {
                await pb.collection('users').update(cloud.user.id, { oldPassword, password, passwordConfirm: password })
                // cambiar la contraseña invalida la sesión: se vuelve a entrar con la nueva
                await pb.collection('users').authWithPassword(email, password)
                toast('Contraseña cambiada')
                setOldPassword('')
                setPassword('')
              } catch (err) {
                toast(translate(err))
              }
            }}
          >
            Cambiar
          </button>
        </div>
        <button
          className="btn danger block"
          onClick={async () => {
            await cloud.signOut()
            toast('Sesión cerrada')
            onClose()
          }}
        >
          Cerrar sesión
        </button>
      </div>
    </Modal>
  )
}

function translate(err: unknown): string {
  if (err instanceof ClientResponseError) {
    if (err.status === 0) return 'No hay conexión con el servidor.'
    if (err.status === 429) return 'Demasiados intentos. Espera unos minutos.'
    const d = (err.response?.data ?? {}) as Record<string, { code?: string } | undefined>
    if (d.email?.code === 'validation_not_unique') return 'Ese email ya tiene cuenta. Inicia sesión.'
    if (d.email) return 'Ese email no es válido.'
    if (d.oldPassword) return 'La contraseña actual no es correcta.'
    if (d.password) return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`
    if (err.status === 400 && /authenticate/i.test(err.message)) return 'Email o contraseña incorrectos.'
  }
  return err instanceof Error ? err.message : String(err)
}

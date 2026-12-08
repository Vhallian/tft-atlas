import { ClientResponseError, type RecordModel } from 'pocketbase'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { Comp } from '../types'
import { pb } from './pb'
import { sanitize } from './store'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/** Usuario con sesión iniciada (registro de la colección `users` de PocketBase). */
export type User = RecordModel

interface Row {
  id: string
  owner: string
  author: string
  name: string
  set: number
  tier: string
  playstyle: string
  is_public: boolean
  data: Partial<Comp>
  created: string
  updated: string
  likes?: number
}

const SAVE_DELAY = 800
export const PAGE_SIZE = 30
export type CommunitySort = 'recent' | 'popular'

export function displayName(user: User | null | undefined): string {
  if (!user) return ''
  return String(user.name || String(user.email ?? '').split('@')[0] || 'Jugador').slice(0, 60)
}

/** PocketBase da las fechas como "2026-10-04 18:32:43.711Z" */
const time = (s: string) => Date.parse(s.replace(' ', 'T'))
const isNotFound = (e: unknown) => e instanceof ClientResponseError && e.status === 404
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function fromRow(r: Row, set: number): Comp {
  return sanitize(
    {
      ...r.data,
      id: r.id,
      name: r.name,
      createdAt: time(r.created),
      updatedAt: time(r.updated),
      cloud: { owner: r.owner, author: r.author, isPublic: r.is_public, likes: r.likes ?? 0 },
    },
    r.set ?? set,
  )
}

function toRow(c: Comp, user: User) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { cloud, ...data } = c
  return {
    owner: user.id,
    author: displayName(user),
    name: c.name.slice(0, 120),
    set: c.set,
    tier: c.tier,
    playstyle: c.playstyle,
    is_public: cloud?.isPublic ?? false,
    data,
  }
}

/** Comps públicas de la comunidad, paginadas */
export async function fetchPublic(set: number, search = '', sort: CommunitySort = 'recent', offset = 0): Promise<Comp[]> {
  const db = pb
  if (!db) return []
  // `~` ya busca «contiene»: se quitan los comodines de SQL que escriba el usuario
  const s = search.trim().replace(/[%_]/g, ' ').trim()
  const filter = s
    ? db.filter('is_public = true && set = {:set} && (name ~ {:s} || author ~ {:s})', { set, s })
    : db.filter('is_public = true && set = {:set}', { set })
  const res = await db.collection('comps').getList<Row>(Math.floor(offset / PAGE_SIZE) + 1, PAGE_SIZE, {
    filter,
    sort: sort === 'popular' ? '-likes,-updated' : '-updated',
    skipTotal: true,
  })
  return res.items.map((r) => fromRow(r, set))
}

/** Una comp concreta (pública o propia) */
export async function fetchComp(id: string, set: number): Promise<Comp | null> {
  if (!pb || !/^[0-9a-f-]{36}$/i.test(id)) return null
  try {
    return fromRow(await pb.collection('comps').getOne<Row>(id), set)
  } catch (e) {
    if (isNotFound(e)) return null
    throw e
  }
}

/**
 * Sesión del usuario y sus comps en la nube.
 * Los cambios se aplican al momento en pantalla y se guardan con un pequeño retardo.
 */
export function useCloud(set: number, onError: (msg: string) => void) {
  const enabled = !!pb
  // La sesión de PocketBase se guarda en el navegador: está disponible al momento.
  const [user, setUser] = useState<User | null>(() => (pb?.authStore.isValid ? pb.authStore.record : null))
  const ready = true
  const [comps, setComps] = useState<Comp[]>([])
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [liked, setLiked] = useState<Set<string>>(new Set())
  const compsRef = useRef<Comp[]>([])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const inFlight = useRef(0)
  // ids que ya existen en el servidor: se editan; el resto se crean
  const stored = useRef(new Set<string>())
  const userRef = useRef<User | null>(null)
  userRef.current = user
  const errRef = useRef(onError)
  errRef.current = onError

  const setAll = (next: Comp[]) => {
    compsRef.current = next
    setComps(next)
  }

  // Sesión: sigue los cambios y renueva el token guardado (si la cuenta ya no existe, se cierra)
  useEffect(() => {
    if (!pb) return
    const unsubscribe = pb.authStore.onChange((_token, record) => setUser(pb!.authStore.isValid ? record : null))
    if (pb.authStore.isValid) {
      pb.collection('users')
        .authRefresh()
        .catch((e) => {
          if (e instanceof ClientResponseError && [401, 403, 404].includes(e.status)) pb!.authStore.clear()
        })
    } else if (pb.authStore.token) pb.authStore.clear()
    return unsubscribe
  }, [])

  // Cargar mis comps al iniciar sesión
  const uid = user?.id
  useEffect(() => {
    const db = pb
    if (!db || !uid) {
      setAll([])
      setLiked(new Set())
      return
    }
    let cancelled = false
    setLoading(true)
    db.collection('comps')
      .getFullList<Row>({ filter: db.filter('owner = {:uid}', { uid }), sort: '-updated' })
      .then(
        (rows) => {
          if (cancelled) return
          stored.current = new Set(rows.map((r) => r.id))
          setAll(rows.map((r) => fromRow(r, set)))
        },
        (e) => !cancelled && errRef.current('No se pudieron cargar tus composiciones: ' + errText(e)),
      )
      .finally(() => !cancelled && setLoading(false))
    // mis «me gusta»
    setLiked(new Set())
    db.collection('comp_likes')
      .getFullList<{ comp: string }>({ filter: db.filter('user = {:uid}', { uid }), fields: 'comp' })
      .then((rows) => !cancelled && setLiked(new Set(rows.map((d) => d.comp))))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [uid, set])

  const save = useCallback(async (id: string) => {
    timers.current.delete(id)
    const c = compsRef.current.find((x) => x.id === id)
    const u = userRef.current
    if (!pb || !c || !u) return
    inFlight.current++
    setStatus('saving')
    let error: unknown = null
    const row = toRow(c, u)
    try {
      // PocketBase no tiene «upsert»: se crea la primera vez y después se edita
      if (stored.current.has(id)) await pb.collection('comps').update(id, row)
      else {
        try {
          await pb.collection('comps').create({ id, ...row })
        } catch (e) {
          // otro guardado de la misma comp llegó antes y ya la creó
          if (!(e instanceof ClientResponseError && e.response?.data?.id)) throw e
          await pb.collection('comps').update(id, row)
        }
        stored.current.add(id)
      }
    } catch (e) {
      error = e
    }
    inFlight.current--
    if (error) {
      setStatus('error')
      errRef.current('Error al guardar: ' + errText(error))
    } else if (inFlight.current === 0 && timers.current.size === 0) setStatus('saved')
  }, [])

  const schedule = useCallback(
    (id: string, delay = SAVE_DELAY) => {
      const t = timers.current.get(id)
      if (t) clearTimeout(t)
      setStatus('saving')
      timers.current.set(
        id,
        setTimeout(() => save(id), delay),
      )
    },
    [save],
  )

  // Guarda lo pendiente si el usuario cambia de pestaña o cierra
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState !== 'hidden') return
      for (const [id, t] of timers.current) {
        clearTimeout(t)
        save(id)
      }
    }
    document.addEventListener('visibilitychange', flush)
    return () => document.removeEventListener('visibilitychange', flush)
  }, [save])

  const update = useCallback(
    (id: string, fn: (c: Comp) => Comp) => {
      const cur = compsRef.current.find((c) => c.id === id)
      if (!cur) return
      const next = { ...fn(cur), updatedAt: Date.now() }
      setAll(compsRef.current.map((c) => (c.id === id ? next : c)))
      schedule(id)
    },
    [schedule],
  )

  /** Añade una comp a la nube (genera un id nuevo). Devuelve el id. */
  const add = useCallback(
    (c: Comp, isPublic = false): string => {
      const u = userRef.current
      const id = crypto.randomUUID()
      const next: Comp = {
        ...c,
        id,
        updatedAt: Date.now(),
        cloud: { owner: u?.id ?? '', author: displayName(u), isPublic },
      }
      setAll([next, ...compsRef.current])
      schedule(id, 0)
      return id
    },
    [schedule],
  )

  const remove = useCallback(async (id: string) => {
    const t = timers.current.get(id)
    if (t) clearTimeout(t)
    timers.current.delete(id)
    const prev = compsRef.current
    setAll(prev.filter((c) => c.id !== id))
    if (!pb) return
    try {
      await pb.collection('comps').delete(id)
      stored.current.delete(id)
    } catch (e) {
      // si nunca llegó a guardarse, no hay nada que borrar
      if (isNotFound(e)) return
      setAll(prev)
      errRef.current('No se pudo borrar: ' + errText(e))
    }
  }, [])

  const renameAuthor = useCallback(async (name: string) => {
    const u = userRef.current
    if (!pb || !u) return
    const clean = name.trim().slice(0, 60)
    try {
      // al editar la propia cuenta, el SDK actualiza también la sesión guardada
      await pb.collection('users').update(u.id, { name: clean })
    } catch (e) {
      return errRef.current(errText(e))
    }
    const mine = compsRef.current.filter((c) => c.cloud && c.cloud.owner === u.id)
    await Promise.allSettled(mine.map((c) => pb!.collection('comps').update(c.id, { author: clean })))
    setAll(compsRef.current.map((c) => (c.cloud ? { ...c, cloud: { ...c.cloud, author: clean } } : c)))
  }, [])

  /** Da o quita «me gusta». Devuelve el nuevo estado o null si falló. */
  const likedRef = useRef(liked)
  likedRef.current = liked
  const toggleLike = useCallback(async (id: string): Promise<boolean | null> => {
    const db = pb
    const u = userRef.current
    if (!db || !u) return null
    const was = likedRef.current.has(id)
    const flip = (on: boolean) =>
      setLiked((prev) => {
        const n = new Set(prev)
        if (on) n.add(id)
        else n.delete(id)
        return n
      })
    flip(!was)
    try {
      if (was) {
        const like = await db
          .collection('comp_likes')
          .getFirstListItem(db.filter('comp = {:id} && user = {:uid}', { id, uid: u.id }))
        await db.collection('comp_likes').delete(like.id)
      } else {
        await db.collection('comp_likes').create({ comp: id, user: u.id })
      }
    } catch {
      flip(was)
      errRef.current('No se pudo guardar el «me gusta»')
      return null
    }
    return !was
  }, [])

  const signOut = useCallback(async () => {
    pb?.authStore.clear()
  }, [])

  return { enabled, ready, user, comps, loading, status, liked, toggleLike, update, add, remove, renameAuthor, signOut }
}

export type Cloud = ReturnType<typeof useCloud>

/** Acceso a la nube desde cualquier componente (botón de «me gusta», etc.) */
export const CloudContext = createContext<{ cloud: Cloud; requestLogin: () => void } | null>(null)
export const useCloudContext = () => useContext(CloudContext)

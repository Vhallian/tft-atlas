import PocketBase from 'pocketbase'

const url = import.meta.env.VITE_POCKETBASE_URL as string | undefined

/** null si no hay PocketBase configurado: la app funciona solo en local. */
export const pb: PocketBase | null = url ? new PocketBase(url) : null

// Varias peticiones iguales a la vez son normales aquí (guardado, «me gusta»): que no se cancelen solas.
pb?.autoCancellation(false)

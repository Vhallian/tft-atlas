// Genera public/data/set.json a partir de MetaTFT (lookups) + Riot Data Dragon (imágenes).
// Alternativa a fetch-data.mjs para cuando CommunityDragon aún no tiene el set.
// Uso: npm run data:metatft
//      npm run data:metatft -- --set=19 --lang=es_es --dd=16.24.1 --file=metatft.json --ddDir=carpeta
//   --file   JSON de MetaTFT en disco (si no, se descarga)
//   --ddDir  carpeta con dd_tft-champion.json, dd_tft-trait.json, dd_tft-item.json y dd_tft-augments.json
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const body = a.replace(/^--/, '')
    const i = body.indexOf('=')
    return i < 0 ? [body, true] : [body.slice(0, i), body.slice(i + 1)]
  }),
)
const SET = Number(args.set ?? 19)
const LANG = args.lang ?? 'es_es'
const DD = args.dd ?? '16.24.1'
const DD_LANG = LANG.replace(/_(\w+)$/, (_, c) => '_' + c.toUpperCase())
const DD_CDN = `https://ddragon.leagueoflegends.com/cdn/${DD}`
const META_CDN = 'https://cdn.metatft.com/file/metatft'
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../public/data/set.json')
const SET_NAMES = { 13: 'En la Arcana', 14: 'Cyber City', 15: 'K.O. Coliseum', 17: 'Set 17', 18: 'Enchanted Wilds', 19: 'Prismatic Tour' }

async function loadMeta() {
  let json
  if (args.file) json = JSON.parse(await readFile(args.file, 'utf8'))
  else {
    const url = `https://data.metatft.com/lookups/TFTSet${SET}_latest_${LANG}.json`
    console.log('Descargando', url)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`)
    json = await res.json()
  }
  for (const k of ['units', 'traits', 'items', 'augments'])
    if (!Array.isArray(json?.[k])) throw new Error(`El JSON de MetaTFT no trae "${k}" como lista`)
  return json
}

/** Data Dragon: devuelve { id_sin_ruta: entrada } */
async function loadDD(kind) {
  let json
  if (args.ddDir) json = JSON.parse(await readFile(join(args.ddDir, `dd_tft-${kind}.json`), 'utf8'))
  else {
    const url = `${DD_CDN}/data/${DD_LANG}/tft-${kind}.json`
    console.log('Descargando', url)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`)
    json = await res.json()
  }
  if (!json?.data || typeof json.data !== 'object') throw new Error(`Data Dragon tft-${kind}: el JSON no trae "data"`)
  return Object.fromEntries(Object.entries(json.data).map(([k, v]) => [k.split('/').pop(), v]))
}

// ---------- utilidades ----------
function fmtNum(n, precision) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '?'
  if (precision != null && precision !== '' && !Number.isNaN(Number(precision))) {
    const p = Number(precision)
    return String(Number(n.toFixed(p)))
  }
  return String(Math.round(n * 100) / 100)
}
const round = (n) => Math.round(n * 100) / 100

/** Sustituye @Var@, @Var*100@ (por si algún texto aún las usa) */
function subVars(text, vars) {
  const lower = {}
  for (const [k, v] of Object.entries(vars ?? {})) lower[k.toLowerCase()] = v
  return text
    .replace(/@([A-Za-z0-9_.{}]+)(\*(\d+(?:\.\d+)?))?@/g, (_, name, __, mult) => {
      let v = lower[name.toLowerCase()]
      if (Array.isArray(v)) return v.map((x) => (mult ? x * Number(mult) : x)).map((x) => fmtNum(x)).join(' / ')
      if (typeof v === 'number') return fmtNum(mult ? v * Number(mult) : v)
      return '?'
    })
    .replace(/@[^@\s]{1,80}@/g, '?')
}

// ---------- etiquetas de iconos ----------
const ICON_LABEL = {
  ap: 'PH', ad: 'DA', as: 'VA', armor: 'Armadura', mr: 'RM', health: 'Vida', mana: 'Maná',
  crit: 'Crít.', critchance: 'Crít.', critdmg: 'Daño crít.', damageamp: 'Amp', dura: 'Durabilidad',
  omnivamp: 'Omnivamp', manaregen: 'Regen. de maná', coin: 'oro',
}
function iconLabel(icon) {
  if (!icon) return ''
  const labels = icon
    .split(',')
    .map((s) => s.trim().replace(/^icon\./i, '').toLowerCase())
    .filter(Boolean)
    .map((k) => ICON_LABEL[k])
    .filter(Boolean)
  return [...new Set(labels)].join('/')
}

// ---------- limpieza de descripciones (misma salida que fetch-data.mjs) ----------
const TAG_CLASS = {
  magicdamage: 'd-magic', physicaldamage: 'd-phys', truedamage: 'd-true', tftbonus: 'd-bonus',
  tftkeyword: 'd-key', rules: 'd-rules', healing: 'd-heal', shield: 'd-shield',
}
// nombre de etiqueta/estilo de MetaTFT -> clave de TAG_CLASS
const STYLE_TAG = {
  colormagic: 'magicdamage', colorphysical: 'physicaldamage', colortrue: 'truedamage', colorstat: 'tftbonus',
  colorhealth: 'healing', colorradiant: 'tftbonus', colormana: 'tftkeyword', colorstatreduced: 'rules',
  bright: 'tftkeyword', keyword: 'tftkeyword', tftkeyword: 'tftkeyword', rules: 'rules', dim: 'rules',
  tftconditionalstyle: 'tftkeyword',
}

// Marcadores privados: resolveDesc los emite para las etiquetas propias; cualquier < o > del origen se escapa
const M_OPEN = '\u0001', M_MID = '\u0002', M_CLOSE = '\u0003'
const open = (k) => `${M_OPEN}${k}${M_MID}`
const closeM = () => M_CLOSE
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' }
const decodeEntities = (t) =>
  t.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (m, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? m
    const c = dec ? Number(dec) : parseInt(hex, 16)
    return c >= 32 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : ''
  })
const escapeHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const CLASSES = new Set(Object.values(TAG_CLASS))

/** Marcadores -> spans permitidos; todo lo demás se escapa. Solo sale <span class="d-xxx">, </span> y <br>. */
function cleanDesc(text) {
  if (!text) return ''
  // los marcadores del texto original no valen: se quitan antes de decodificar
  const t = decodeEntities(text)
  // separa marcadores (propios) del texto (ajeno)
  let out = ''
  let depth = 0
  const parts = t.split(/(\u0001[a-z]+\u0002|\u0003)/)
  for (const p of parts) {
    const mo = p.match(/^\u0001([a-z]+)\u0002$/)
    if (mo) {
      const cls = TAG_CLASS[mo[1]]
      if (cls && CLASSES.has(cls) && /^d-[a-z]+$/.test(cls)) {
        out += `<span class="${cls}">`
        depth++
      }
    } else if (p === M_CLOSE) {
      if (depth > 0) {
        out += '</span>'
        depth--
      }
    } else out += escapeHtml(p.replace(/[\u0001-\u0003]/g, ''))
  }
  out += '</span>'.repeat(depth)
  return out.replace(/\n{3,}/g, '\n\n').trim().replace(/\n/g, '<br>')
}

// ---------- curvas y atributos ----------
const attrsOf = (s) => {
  const o = {}
  for (const m of s.matchAll(/([A-Za-z]+)\s*=\s*"([^"]*)"/g)) o[m[1].toLowerCase()] = m[2]
  return o
}

function makeCurve(...tables) {
  const map = new Map()
  for (const t of tables) for (const [k, v] of Object.entries(t ?? {})) if (!map.has(k.toLowerCase())) map.set(k.toLowerCase(), v)
  return (row) => (row ? map.get(row.toLowerCase()) : undefined)
}

/** Valor de una fila en x (con interpolación lineal; extremos se mantienen) */
function sampleAt(pts, x) {
  const p = [...pts].sort((a, b) => a[0] - b[0])
  const exact = p.find((q) => q[0] === x)
  if (exact) return exact[1]
  if (x <= p[0][0]) return p[0][1]
  if (x >= p[p.length - 1][0]) return p[p.length - 1][1]
  for (let i = 0; i < p.length - 1; i++) {
    const [x0, y0] = p[i]
    const [x1, y1] = p[i + 1]
    if (x >= x0 && x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return p[0][1]
}

function formatValue(v, format, precision) {
  if (typeof v !== 'number') return '?'
  const f = (format ?? '').toLowerCase()
  if (f === 'percent' || f === 'p') return fmtNum(v * 100, precision) + '%'
  if (f === 'percentminusone') return fmtNum((v - 1) * 100, precision) + '%'
  if (f === 'invertedpercent') return fmtNum((1 - v) * 100, precision) + '%'
  if (f === 'minus1') return fmtNum(v - 1, precision)
  return fmtNum(v, precision)
}

/** Valores de una fila; en unidades, sin column y con puntos por estrella, devuelve hasta 3 valores */
function curveValues(curve, a, isUnit) {
  const pts = curve(a.row) ?? curve(a.fallbackrow)
  if (!pts?.length) return null
  if (a.column != null && a.column !== '') return [sampleAt(pts, Number(a.column))]
  const hasStars = isUnit && pts.some((p) => p[0] === 2 || p[0] === 3)
  if (hasStars) {
    const vs = [1, 2, 3].map((x) => sampleAt(pts, x))
    return vs
  }
  return [pts.find((p) => p[0] === 1)?.[1] ?? pts[0][1]]
}

function joinStars(vals, format, precision) {
  const strs = vals.map((v) => formatValue(v, format, precision))
  return strs.every((s) => s === strs[0]) ? strs[0] : strs.join(' / ')
}

const withIcon = (s, icon) => {
  const l = iconLabel(icon)
  return l ? `${s} [${l}]` : s
}
const wrapStyle = (s, style) => {
  const k = STYLE_TAG[(style ?? '').toLowerCase()]
  return k ? `${open(k)}${s}${closeM()}` : s
}

/**
 * Convierte el marcado de MetaTFT en el marcado intermedio que entiende cleanDesc.
 * ctx = { curve, attrs(id) -> { values, resolved } | undefined, isUnit, vars }
 */
function resolveDesc(text, ctx) {
  if (!text) return ''
  let t = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/\{[^{}]*\}/g, '')
  const stack = []
  let out = ''
  let last = 0
  const re = /<(\/?)([A-Za-z0-9_]*)([^<>]*?)(\/?)>/g
  let m
  while ((m = re.exec(t))) {
    out += t.slice(last, m.index)
    last = re.lastIndex
    const [, close, name, rest, selfClose] = m
    const lname = name.toLowerCase()
    if (close) {
      const top = stack.pop()
      if (top) out += closeM()
      continue
    }
    if (lname === 'tftcurvetable') {
      const a = attrsOf(rest)
      const vals = curveValues(ctx.curve, a, ctx.isUnit)
      const s = vals ? joinStars(vals, a.format, a.precision) : '?'
      out += wrapStyle(withIcon(s, a.icon), a.style)
    } else if (lname === 'tftattribute') {
      const a = attrsOf(rest)
      const id = a.attributeid
      const at = id ? ctx.attrs(id) : undefined
      let s
      if (at?.resolved && at.values?.length) {
        const vs = ctx.isUnit ? at.values.slice(0, 3) : at.values.slice(0, 1)
        s = joinStars(vs, a.format, a.precision)
      } else if (a.fallbackrow && ctx.curve(a.fallbackrow)) {
        s = joinStars(curveValues(ctx.curve, a, ctx.isUnit), a.format, a.precision)
      } else if (id && /^TFT(Trait|Spell|Item)Attributes\./i.test(id)) s = '—' // valor de combate (runtime)
      else s = id ? '—' : '?' // sin valor conocido: dato de combate
      out += wrapStyle(withIcon(s, a.icon), a.style)
    } else if (lname === 'img') {
      const l = iconLabel(attrsOf(rest).id)
      out += l ? `[${l}]` : ''
    } else if (selfClose) {
      // etiqueta autocerrada desconocida: se ignora
    } else {
      const k = STYLE_TAG[lname] ?? null
      if (k) out += open(k)
      stack.push(k)
    }
  }
  out += t.slice(last)
  while (stack.length) {
    const top = stack.pop()
    if (top) out += closeM()
  }
  return subVars(out, ctx.vars)
}

function makeCtx(obj, { isUnit = false, vars } = {}) {
  const curve = makeCurve(obj.curveTable, obj.curveValues, obj.ability?.curveTable, obj.ability?.curveValues)
  const av = new Map()
  const put = (k, v) => av.has(k.toLowerCase()) || av.set(k.toLowerCase(), v)
  for (const [k, v] of Object.entries(obj.ability?.attributeValues ?? {})) put(k, { values: v, resolved: true })
  for (const [k, v] of Object.entries(obj.attributeValues ?? {})) put(k, { values: v, resolved: true })
  for (const [k, v] of Object.entries(obj.attributeCalcs ?? {})) put(k, { values: v.values, resolved: !!v.resolved && !!v.values?.length })
  return { curve, attrs: (id) => av.get(id.toLowerCase()), isUnit, vars: vars ?? obj.effects }
}

const describe = (text, obj, opts) => cleanDesc(resolveDesc(text, makeCtx(obj, opts)))

/** statLine -> ["+20% DA", ...] */
function statsOf(item) {
  const ctx = makeCtx(item)
  const out = []
  for (const m of (item.statLine ?? '').matchAll(/<TFTCurveTable([^<>]*?)\/?>/gi)) {
    const a = attrsOf(m[1])
    const vals = curveValues(ctx.curve, a, false)
    if (!vals || typeof vals[0] !== 'number' || vals[0] === 0) continue
    const v = formatValue(vals[0], a.format, a.precision)
    const label = iconLabel(a.icon)
    out.push(`${v.startsWith('-') ? '' : '+'}${v}${label ? ' ' + label : ''}`)
  }
  return out
}

// ---------- traits / roles ----------
const STYLE_MAP = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 6, 6: 4 }
const ROLE_PREFIX = { Magic: 'AP', Attack: 'AD', Hybrid: 'Hybrid' }
const ROLE_KIND = { Tank: 'Tank', Caster: 'Caster', Fighter: 'Fighter', Marksman: 'Carry', Assassin: 'Reaper', Specialist: 'Specialist' }
function roleOf(role) {
  const m = (role ?? '').match(/^DA_Role_(Magic|Attack|Hybrid)(Tank|Caster|Fighter|Marksman|Assassin|Specialist)(?:_|$)/)
  return m ? ROLE_PREFIX[m[1]] + ROLE_KIND[m[2]] : null
}

// ---------- main ----------
const raw = await loadMeta()
const [ddChamp, ddTrait, ddItem, ddAug] = await Promise.all(['champion', 'trait', 'item', 'augments'].map(loadDD))
const lowerFile = (icon) => (icon ?? '').toLowerCase()

// Rasgos
const traitByApi = new Map(raw.traits.map((t) => [t.apiName, t]))
const traits = raw.traits.map((t) => {
  const ctx = makeCtx(t)
  const parts = [t.desc, ...(t.effects ?? []).map((e) => e.desc)].filter(Boolean)
  const desc = cleanDesc(parts.map((p) => resolveDesc(p, ctx)).join('\n'))
  const byMin = new Map()
  for (const e of t.effects ?? []) {
    if (e.minUnits == null) continue
    const eff = { min: e.minUnits, max: e.maxUnits, style: STYLE_MAP[e.style] ?? e.style }
    const prev = byMin.get(eff.min)
    if (prev) console.warn(`  Rasgo ${t.apiName}: efectos repetidos con minUnits=${eff.min}`)
    // Repetidos: MetaTFT trae a veces una entrada marcador con max < min; gana la válida y, si empatan, el estilo mayor
    const valid = (x) => x.max == null || x.max >= x.min
    if (!prev || (valid(eff) && !valid(prev)) || (valid(eff) === valid(prev) && eff.style > prev.style))
      byMin.set(eff.min, eff)
  }
  const effects = [...byMin.values()]
  const img = ddTrait[t.apiName]?.image?.full
  return { api: t.apiName, name: t.name, icon: img ? `${DD_CDN}/img/tft-trait/${encodeURIComponent(img)}` : null, desc, effects }
})
const traitNames = new Set(traits.map((t) => t.name))

// Campeones
const CHAMP_COSTS = [1, 2, 3, 4, 5, 7]
const units = raw.units.filter((u) => u.shopUnit && u.traits?.length && CHAMP_COSTS.includes(u.cost))
const nameCount = {}
for (const u of units) nameCount[u.name] = (nameCount[u.name] ?? 0) + 1
function uniqueTraitName(u) {
  const idx = (u.traitApiNames ?? []).findIndex((a) => a.includes('UniqueTrait'))
  if (idx >= 0) return u.traits[idx]
  const solo = u.traits.find((tn) => units.filter((o) => o.traits.includes(tn)).length === 1)
  return solo ?? u.traits[0]
}
// Desbloqueo: texto plano (sin etiquetas) de cada condición y, si lo hay, el nivel mínimo del jugador
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
function unlockOf(u) {
  if (!u.unlock) return null
  let conditions = (u.unlock.conditions ?? []).map((c) => plain(c.text)).filter(Boolean)
  if (!conditions.length) conditions = plain(u.unlock.manual_conditions).split(' / ').filter(Boolean)
  if (!conditions.length) return null
  return { conditions, ...(u.unlock.levelRequired > 0 && { level: u.unlock.levelRequired }) }
}

const champions = units
  .map((u) => {
    const s = u.stats ?? {}
    const dd = ddChamp[u.apiName]
    const unknown = u.traits.filter((t) => !traitNames.has(t))
    if (unknown.length) console.warn('  Rasgo desconocido en', u.apiName, unknown)
    return {
      api: u.apiName,
      name: nameCount[u.name] > 1 ? `${u.name} (${uniqueTraitName(u)})` : u.name,
      cost: u.cost,
      traits: u.traits,
      role: roleOf(u.role),
      icon: dd?.image?.icon ? `${DD_CDN}/img/tft-champion/${encodeURIComponent(dd.image.icon)}` : null,
      splash: dd?.image?.full ? `${DD_CDN}/img/tft-champion/${encodeURIComponent(dd.image.full)}` : null,
      stats: {
        hp: s.hp, ad: s.damage, as: round(s.attackSpeed), armor: s.armor, mr: s.magicResist,
        mana: s.mana, initialMana: s.initialMana, range: s.range, crit: round(s.critChance), critMult: round(s.critMultiplier),
      },
      ability: { name: u.ability?.name ?? '', icon: null, desc: describe(u.ability?.desc ?? '', u, { isUnit: true, vars: u.ability?.variables }) },
      ...(unlockOf(u) && { unlock: unlockOf(u) }),
    }
  })
  .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'es'))

// Objetos
const EXCLUDE_API = /Selector|PrismaticQuestItem|LuckyItemChest|MasterworkUpgrade|ScissorSalvager/
const hasTag = (i, re) => (i.tags ?? []).some((t) => re.test(t))
const items = []
const omitted = []
const seenApi = new Set()
const itemIcon = (i) => {
  const dd = ddItem[i.apiName]?.image?.full
  if (dd) return `${DD_CDN}/img/tft-item/${encodeURIComponent(dd)}`
  return i.icon ? `${META_CDN}/items/${encodeURIComponent(lowerFile(i.icon))}.png` : null
}
for (const i of raw.items) {
  if (!i.name || i.apiName === 'TFT_Emblem_CHANGEME' || EXCLUDE_API.test(i.apiName) || hasTag(i, /Consumable|PrismaticQuestItem/)) continue
  if (seenApi.has(i.apiName)) continue
  let category = null
  let extra = {}
  if (hasTag(i, /^Item\.Equippable\.Item\.Component$/)) category = 'component'
  else if (hasTag(i, /^(Emblem|Item\.Equippable\.Item\.Emblem)$/)) {
    const tr = traitByApi.get(i.associatedTraits?.[0])
    if (tr) {
      category = 'emblem'
      extra = { trait: tr.name }
    } else {
      console.warn('  Emblema sin rasgo, se omite:', i.apiName)
      continue
    }
  } else if (hasTag(i, /^(Radiant|Item\.Equippable\.Item\.Radiant)$/)) category = 'radiant'
  else if (hasTag(i, /^(Artifact|Item\.Equippable\.Item\.Artifact)$/)) category = 'artifact'
  else if (hasTag(i, /^Item\.Equippable\.Item\.Support$/)) category = 'support'
  else if (i.composition?.length === 2) category = 'completed'
  if (!category) {
    omitted.push(i.apiName)
    continue
  }
  seenApi.add(i.apiName)
  items.push({
    api: i.apiName,
    name: i.name,
    icon: itemIcon(i),
    category,
    from: i.composition?.length === 2 ? i.composition : [],
    desc: describe(i.desc ?? '', i),
    stats: statsOf(i),
    ...extra,
  })
}

// Aumentos
const TIERS = { Silver: 1, Gold: 2, Prismatic: 3 }
const augments = []
const augSeen = new Set()
for (const a of raw.augments) {
  if (/_Level\d+$/.test(a.apiName)) continue // variantes internas (p. ej. copias de Esquema piramidal para el rival)
  if (!a.name?.trim() || augSeen.has(a.name) || augSeen.has(a.apiName)) continue  // apiName repetido = variante con otro nombre
  augSeen.add(a.name).add(a.apiName)
  const dd = ddAug[a.apiName]?.image?.full
  augments.push({
    api: a.apiName,
    name: a.name,
    icon: dd ? `${DD_CDN}/img/tft-augment/${encodeURIComponent(dd)}` : a.icon ? `${META_CDN}/augments/${encodeURIComponent(lowerFile(a.icon))}.png` : null,
    tier: TIERS[a.rarity] ?? 0,
    desc: describe(a.desc ?? '', a),
    traits: (a.associatedTraits ?? []).map((x) => traitByApi.get(x)?.name).filter((n) => n && traitNames.has(n)),
  })
}
augments.sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name, 'es'))

const out = {
  set: SET,
  setName: SET_NAMES[SET] ?? raw._metadata?.setName ?? `Set ${SET}`,
  lang: LANG,
  version: raw._metadata?.release?.match(/\d+\.\d+\.\d+/)?.[0] ?? raw._metadata?.patch ?? null,
  generatedAt: new Date().toISOString(),
  source: 'metatft',
  traits,
  champions,
  items,
  augments,
}
await mkdir(dirname(OUT), { recursive: true })
await writeFile(OUT, JSON.stringify(out))

// ---------- resumen ----------
const countBy = (arr, f) => arr.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {})
console.log(`OK → ${OUT}`)
console.log(`  ${champions.length} campeones por coste:`, countBy(champions, (c) => c.cost))
console.log(`  ${traits.length} rasgos, ${augments.length} aumentos por tier:`, countBy(augments, (a) => a.tier))
console.log('  objetos por categoría:', countBy(items, (i) => i.category))
console.log(`  objetos omitidos (${omitted.length}):`, omitted.join(', '))

// descripciones con "?" (descontando los "¿" legítimos del español)
const bad = (d) => (d.match(/\?/g) ?? []).length > (d.match(/¿/g) ?? []).length
const groups = {
  rasgos: traits.map((t) => [t.name, t.desc]),
  campeones: champions.map((c) => [c.name, c.ability.desc]),
  objetos: items.flatMap((i) => [[i.name, i.desc], ...i.stats.map((s) => [i.name + ' (stats)', s])]),
  aumentos: augments.map((a) => [a.name, a.desc]),
}
for (const [g, list] of Object.entries(groups)) {
  const b = list.filter(([, d]) => bad(d))
  console.log(`  descripciones con "?" en ${g}: ${b.length}/${list.length}`)
  for (const [n, d] of b.slice(0, 3)) console.log(`    - ${n}: ${d.slice(0, 300)}`)
}

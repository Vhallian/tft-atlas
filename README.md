# TFT Atlas

Constructor de composiciones de **Teamfight Tactics** (Set 19 · Prismatic Tour) con datos reales del juego.

## Qué incluye

- **Arena hexagonal 4×7**: arrastra campeones, muévelos o intercámbialos, doble clic para estrellas, clic derecho para quitar.
- **Rasgos en vivo**: umbrales bronce/plata/oro/prismático, emblemas incluidos, cuántas unidades faltan.
- **Plan por nivel (3–10)**: un tablero por nivel con contador de unidades (X/nivel), etapa objetivo, notas,
  probabilidades de tienda y valor del tablero. Marca cuál es la composición final.
- **Objetos**: builds por carry con variantes (mejor en ranura + alternativas), prioridad de slam y
  componentes necesarios calculados automáticamente.
- **Aumentos**: buscador de los 400+ aumentos (plata/oro/prismático) con sugerencias relacionadas con tu comp,
  prioridad (clave/bueno/situacional) y notas.
- **Estrategia**: early/mid/late, posicionamiento, condiciones, consejos y sustituciones de unidades.
- **Guía**: vista de lectura para consultar en partida, imprimir o compartir.
- **Cuentas y nube (con PocketBase)**: cada usuario inicia sesión y sus comps se guardan solas en la base
  de datos. Cada comp puede ser **privada** o **pública**; las públicas aparecen en **Comunidad** para todos,
  con **me gusta**, orden por *Populares* o *Recientes* y paginación.
- **Sin cuenta**: todo funciona igual guardando en el navegador. Exporta/importa JSON o comparte
  una comp con un enlace.

## Uso

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # genera dist/ (web estática, se puede subir a GitHub Pages, Netlify, etc.)
```

## Base de datos y cuentas (PocketBase)

La web y la API se sirven desde un PocketBase en el VPS: **https://tft.aventrama.com**
(contenedor `tft-atlas-pocketbase`, 256 MB, en `/opt/tft-atlas`). Sin `VITE_POCKETBASE_URL` la web funciona
solo en el navegador. La compilación de producción la toma de `.env.production`.

- `pocketbase/pb_migrations`: esquema y reglas de seguridad (cualquiera lee las comps públicas; solo el dueño
  crea, edita o borra las suyas; un «me gusta» por usuario y solo en comps públicas).
- `pocketbase/pb_hooks/likes.pb.js`: mantiene el contador de «me gusta» sin tocar la fecha de edición.
- Se entra con email y contraseña (mín. 8 caracteres) o con Discord.

### Desplegar

```bash
bash scripts/deploy.sh        # PocketBase + web
bash scripts/deploy.sh web    # solo la web
```

Las migraciones se aplican al arrancar. Las claves de Discord viven solo en `/opt/tft-atlas/.env` del servidor
y la cuenta del panel (`/_/`) en `/opt/tft-atlas/superuser.txt`.

### Iniciar sesión con Discord

En [discord.com/developers/applications](https://discord.com/developers/applications) → tu aplicación →
**OAuth2 → Redirects** debe estar `https://tft.aventrama.com/api/oauth2-redirect`.
Las claves se cambian en el panel: **Collections → users → ⚙ → OAuth2 → Discord**.

### Moderación

Desde el panel `https://tft.aventrama.com/_/` → **comps**: cambia `is_public` a `false` o borra la fila.

### Vista previa al compartir

Las etiquetas Open Graph de `index.html` y la imagen `public/og.png` apuntan a `https://tft.aventrama.com`.
Si cambias de dominio, actualiza esas URLs.

### De dónde viene

Hasta diciembre de 2026 usaba un Supabase autoalojado. `scripts/migrate-supabase.sh` copió sus datos
(usuarios, comps y «me gusta») con `pocketbase/pb_import/`.

## Actualizar datos del juego

Los datos se guardan en `public/data/set.json` (español). Hay dos scripts:

```bash
npm run data:metatft         # Set 19 actual: MetaTFT + imágenes de Riot Data Dragon
npm run data                 # CommunityDragon (set más reciente)
npm run data -- --set=19     # CommunityDragon, un set concreto
```

- **`data:metatft`** (`scripts/fetch-data-metatft.mjs`): lee `data.metatft.com/lookups/TFTSet19_latest_es_es.json`
  (rasgos, umbrales, habilidades, recetas) y las imágenes de Data Dragon (`--dd=16.24.1` para cambiar de versión).
  Es una fuente no oficial: tras cada parche, regenera y revisa que los conteos del resumen tengan sentido.
- **`data`** (`scripts/fetch-data.mjs`): la fuente original. A 12 de diciembre de 2026 CommunityDragon aún no incluye
  el Set 19; cuando lo haga, conviene volver a ella. Los identificadores de campeones, objetos y aumentos del Set 19
  coinciden con los de Riot, así que las comps guardadas deberían seguir valiendo (compruébalo al cambiar).

Las probabilidades de tienda, tamaños de bolsa y ritmo de niveles están en `src/lib/constants.ts` (las probabilidades
son las del Set 18; los tamaños de bolsa coinciden con el Set 19). En el Set 19 los campeones de coste 7 salen en la
franja de coste 5 de la tienda.

Las comps se guardan por set: las del Set 18 no se ven con el Set 19 cargado, pero no se borran.

TFT Atlas no está afiliado a Riot Games.

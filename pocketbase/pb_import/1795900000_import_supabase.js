/// <reference path="../pb_data/types.d.ts" />

// Importación única de los datos del antiguo Supabase.
// No está en pb_migrations: solo la lanza scripts/migrate-supabase.sh con
//   pocketbase migrate up --migrationsDir=/pb/pb_import
// Lee /pb/pb_data/import/supabase.json (lo genera el mismo script en el servidor).
// Es idempotente: lo que ya existe (mismo email, mismo id de comp) no se duplica.
migrate((app) => {
  const path = "/pb/pb_data/import/supabase.json";
  let raw;
  try {
    raw = $os.readFile(path);
  } catch (_) {
    console.log("[import] no hay " + path + ": nada que importar");
    return;
  }
  const data = JSON.parse(typeof raw === "string" ? raw : toString(raw));

  // Supabase da fechas ISO; PocketBase las guarda como "2006-01-02 15:04:05.000Z".
  const pbDate = (iso) => new Date(iso).toISOString().replace("T", " ");

  const users = app.findCollectionByNameOrId("users");
  const externalAuths = app.findCollectionByNameOrId("_externalAuths");
  const comps = app.findCollectionByNameOrId("comps");
  const likes = app.findCollectionByNameOrId("comp_likes");
  const userId = {}; // id de Supabase -> id de PocketBase

  for (const u of data.users || []) {
    let rec = null;
    try {
      rec = app.findAuthRecordByEmail("users", u.email);
    } catch (_) {}
    if (!rec) {
      rec = new Record(users);
      rec.set("email", u.email);
      rec.set("verified", true);
      rec.set("name", String(u.name || "").slice(0, 60));
      // Contraseña aleatoria que nadie conoce: estos usuarios entran con Discord.
      rec.setPassword($security.randomString(48));
      app.save(rec);
    }
    userId[u.id] = rec.id;

    // Vincula su cuenta de Discord para que, al entrar, caiga en este mismo usuario.
    for (const ident of u.identities || []) {
      if (ident.provider !== "discord" || !ident.provider_id) continue;
      let ea = null;
      try {
        ea = app.findFirstRecordByFilter("_externalAuths", "provider = 'discord' && providerId = {:pid}", {
          pid: String(ident.provider_id),
        });
      } catch (_) {}
      if (ea) continue;
      ea = new Record(externalAuths);
      ea.set("collectionRef", users.id);
      ea.set("recordRef", rec.id);
      ea.set("provider", "discord");
      ea.set("providerId", String(ident.provider_id));
      app.save(ea);
    }
  }

  let nComps = 0;
  for (const c of data.comps || []) {
    const owner = userId[c.owner];
    if (!owner) throw new Error("[import] comp " + c.id + " sin dueño importado");
    let exists = false;
    try {
      app.findRecordById("comps", c.id);
      exists = true;
    } catch (_) {}
    if (exists) continue;
    const rec = new Record(comps);
    rec.set("id", c.id);
    rec.set("owner", owner);
    rec.set("author", String(c.author || "").slice(0, 60));
    rec.set("name", String(c.name || "").slice(0, 120));
    rec.set("set", c.set);
    rec.set("tier", c.tier || "");
    rec.set("playstyle", c.playstyle || "");
    rec.set("is_public", !!c.is_public);
    rec.set("data", c.data);
    app.save(rec);
    // Conserva las fechas originales (las autodate se rellenan al guardar).
    app
      .db()
      .newQuery("UPDATE comps SET created = {:c}, updated = {:u} WHERE id = {:id}")
      .bind({ c: pbDate(c.created_at), u: pbDate(c.updated_at), id: c.id })
      .execute();
    nComps++;
  }

  let nLikes = 0;
  for (const l of data.likes || []) {
    const user = userId[l.user_id];
    if (!user) continue;
    let exists = false;
    try {
      app.findFirstRecordByFilter("comp_likes", "comp = {:c} && user = {:u}", { c: l.comp_id, u: user });
      exists = true;
    } catch (_) {}
    if (exists) continue;
    const rec = new Record(likes);
    rec.set("comp", l.comp_id);
    rec.set("user", user);
    app.save(rec);
    nLikes++;
  }
  // Recalcula los contadores desde cero (no depende de que el hook esté cargado aquí).
  app.db().newQuery("UPDATE comps SET likes = (SELECT COUNT(*) FROM comp_likes WHERE comp_likes.comp = comps.id)").execute();

  console.log(
    "[import] usuarios: " + Object.keys(userId).length + ", comps nuevas: " + nComps + ", me gusta nuevos: " + nLikes,
  );
});

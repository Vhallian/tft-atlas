/// <reference path="../pb_data/types.d.ts" />

// TFT Atlas: cuentas, composiciones y «me gusta».
// Traducción a PocketBase del antiguo supabase/schema.sql (mismas reglas de seguridad).
migrate(
  (app) => {
    // ---------- Usuarios ----------
    // Se entra con email y contraseña (sin confirmar el correo, como antes) o con Discord.
    const users = app.findCollectionByNameOrId("users");
    users.passwordAuth.enabled = true;
    users.passwordAuth.identityFields = ["email"];
    users.oauth2.enabled = true;
    users.oauth2.mappedFields.name = "name";
    // Las claves de Discord llegan del .env del servidor; si faltan, se ponen en el panel.
    const discordId = $os.getenv("DISCORD_CLIENT_ID");
    const discordSecret = $os.getenv("DISCORD_CLIENT_SECRET");
    if (discordId && discordSecret) {
      users.oauth2.providers = [{ name: "discord", clientId: discordId, clientSecret: discordSecret }];
    }
    // Cada usuario solo ve y toca su propia cuenta: nadie puede listar emails ajenos.
    const self = "@request.auth.id != '' && id = @request.auth.id";
    users.listRule = self;
    users.viewRule = self;
    users.updateRule = self;
    users.deleteRule = self;
    const nameField = users.fields.getByName("name");
    if (nameField) nameField.max = 60;
    app.save(users);

    // ---------- Composiciones ----------
    // El id es un UUID: los enlaces públicos (#/guide/<uuid>) y la app lo generan así.
    const uuid = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
    const mine = "@request.auth.id != '' && owner = @request.auth.id";
    const comps = new Collection({
      type: "base",
      name: "comps",
      // Cualquiera lee las públicas; las privadas solo su dueño.
      listRule: "is_public = true || (" + mine + ")",
      viewRule: "is_public = true || (" + mine + ")",
      // Solo se crea a tu nombre y nadie fija el contador de «me gusta» a mano.
      createRule: "@request.auth.id != '' && @request.body.owner = @request.auth.id && @request.body.likes:isset = false",
      // El dueño no se puede cambiar y el contador tampoco.
      updateRule:
        mine +
        " && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id) && @request.body.likes:isset = false",
      deleteRule: mine,
      fields: [
        {
          name: "id",
          type: "text",
          system: true,
          primaryKey: true,
          required: true,
          min: 36,
          max: 36,
          pattern: uuid,
          autogeneratePattern: "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
        },
        { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "author", type: "text", max: 60 },
        { name: "name", type: "text", max: 120 },
        { name: "set", type: "number", required: true, onlyInt: true, min: 1, max: 999 },
        { name: "tier", type: "text", max: 20 },
        { name: "playstyle", type: "text", max: 40 },
        { name: "is_public", type: "bool" },
        { name: "data", type: "json", required: true, maxSize: 200000 },
        { name: "likes", type: "number", onlyInt: true, min: 0 },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE INDEX idx_comps_owner ON comps (owner, updated)",
        "CREATE INDEX idx_comps_public ON comps (`set`, is_public, updated)",
        "CREATE INDEX idx_comps_popular ON comps (`set`, is_public, likes, updated)",
      ],
    });
    app.save(comps);

    // ---------- «Me gusta»: un voto por usuario y comp ----------
    const likes = new Collection({
      type: "base",
      name: "comp_likes",
      listRule: "@request.auth.id != '' && user = @request.auth.id",
      viewRule: "@request.auth.id != '' && user = @request.auth.id",
      // Solo a tu nombre y solo en comps públicas.
      createRule: "@request.auth.id != '' && @request.body.user = @request.auth.id && comp.is_public = true",
      updateRule: null,
      deleteRule: "@request.auth.id != '' && user = @request.auth.id",
      fields: [
        { name: "comp", type: "relation", required: true, collectionId: comps.id, maxSelect: 1, cascadeDelete: true },
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_comp_likes_unique ON comp_likes (comp, user)",
        "CREATE INDEX idx_comp_likes_user ON comp_likes (user)",
      ],
    });
    app.save(likes);

    // ---------- Ajustes de seguridad ----------
    const settings = app.settings();
    settings.meta.appName = "TFT Atlas";
    settings.meta.appURL = "https://tft.aventrama.com";
    // Sin peticiones en lote: todo pasa por las reglas una a una.
    settings.batch.enabled = false;
    // Detrás de Traefik: la IP real llega en X-Forwarded-For (la añade el proxy).
    settings.trustedProxy.headers = ["X-Forwarded-For"];
    settings.trustedProxy.useLeftmostIP = false;
    settings.rateLimits.enabled = true;
    settings.rateLimits.rules = [
      { label: "*:auth", audience: "", duration: 60, maxRequests: 10 },
      { label: "users:create", audience: "", duration: 3600, maxRequests: 10 },
      { label: "/api/", audience: "", duration: 10, maxRequests: 300 },
    ];
    settings.backups.cron = "0 4 * * *";
    settings.backups.cronMaxKeep = 7;
    settings.logs.maxDays = 14;
    app.save(settings);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("comp_likes"));
    app.delete(app.findCollectionByNameOrId("comps"));
  },
);

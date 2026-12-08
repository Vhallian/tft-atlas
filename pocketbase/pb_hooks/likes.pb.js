/// <reference path="../pb_data/types.d.ts" />

// Mantiene comps.likes al día cuando se da o se quita un «me gusta».
// Va en SQL directo (y atómico) para no pasar por las reglas ni tocar `updated`:
// un «me gusta» no debe mover la comp en el orden de «Recientes».

onRecordAfterCreateSuccess((e) => {
  e.app
    .db()
    .newQuery("UPDATE comps SET likes = likes + 1 WHERE id = {:id}")
    .bind({ id: e.record.get("comp") })
    .execute();
  e.next();
}, "comp_likes");

onRecordAfterDeleteSuccess((e) => {
  e.app
    .db()
    .newQuery("UPDATE comps SET likes = MAX(likes - 1, 0) WHERE id = {:id}")
    .bind({ id: e.record.get("comp") })
    .execute();
  e.next();
}, "comp_likes");

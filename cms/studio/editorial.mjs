import { MarketingError, isId } from "./marketing.mjs";

const invalid = () => {
  throw new MarketingError(
    422,
    "Revisa las ideas, conexiones y el tamaño del documento.",
  );
};
const point = (p) =>
  p &&
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  p.x >= 0 &&
  p.x <= 2400 &&
  p.y >= 0 &&
  p.y <= 1600;
export function validateEditorial(kind, input) {
  if (
    !input ||
    !isId(input.id) ||
    !Number.isInteger(input.revision || 0) ||
    (input.revision || 0) < 0 ||
    typeof input.title !== "string" ||
    !input.title.trim() ||
    input.title.length > 150 ||
    Buffer.byteLength(JSON.stringify(input)) > 512000
  )
    invalid();
  if (kind === "draft") {
    if (
      !["article", "social"].includes(input.kind) ||
      typeof input.body !== "string" ||
      !input.body.trim() ||
      input.body.length > 30000 ||
      typeof input.author !== "string" ||
      !input.author.trim() ||
      input.author.length > 150
    )
      invalid();
    return {
      id: input.id,
      revision: input.revision || 0,
      kind: input.kind,
      title: input.title.trim(),
      body: input.body,
      author: input.author.trim(),
    };
  }
  if (
    !isId(input.root) ||
    !Array.isArray(input.nodes) ||
    input.nodes.length < 1 ||
    input.nodes.length > 150 ||
    !Array.isArray(input.edges) ||
    input.edges.length > 400 ||
    !Array.isArray(input.strokes) ||
    input.strokes.length > 100
  )
    invalid();
  const nodes = input.nodes.map((n) => {
    if (
      !point(n) ||
      !isId(n.id) ||
      typeof n.title !== "string" ||
      !n.title.trim() ||
      n.title.length > 150 ||
      typeof n.notes !== "string" ||
      n.notes.length > 12000 ||
      !["blue", "coffee", "green", "rose"].includes(n.color) ||
      (n.article && !isId(n.article)) ||
      (n.social && !isId(n.social))
    )
      invalid();
    return {
      id: n.id,
      title: n.title,
      notes: n.notes,
      color: n.color,
      x: n.x,
      y: n.y,
      ...(n.article ? { article: n.article } : {}),
      ...(n.social ? { social: n.social } : {}),
    };
  });
  const ids = new Set(nodes.map((n) => n.id));
  if (ids.size !== nodes.length || !ids.has(input.root)) invalid();
  const edges = input.edges.map((e) => {
    if (
      !isId(e.id) ||
      !ids.has(e.from) ||
      !ids.has(e.to) ||
      e.from === e.to ||
      typeof e.label !== "string" ||
      e.label.length > 100
    )
      invalid();
    return { id: e.id, from: e.from, to: e.to, label: e.label };
  });
  if (new Set(edges.map((e) => e.id)).size !== edges.length) invalid();
  const strokes = input.strokes.map((s) => {
    if (
      !isId(s.id) ||
      !Array.isArray(s.points) ||
      s.points.length < 2 ||
      s.points.length > 3000 ||
      s.points.some((p) => !point(p))
    )
      invalid();
    return { id: s.id, points: s.points.map((p) => ({ x: p.x, y: p.y })) };
  });
  return {
    id: input.id,
    revision: input.revision || 0,
    title: input.title.trim(),
    root: input.root,
    nodes,
    edges,
    strokes,
  };
}
export function createEditorial({ cms }) {
  let queue = Promise.resolve();
  const locked = (fn) => {
    const task = queue.then(fn);
    queue = task.catch(() => {});
    return task;
  };
  const rows = (access, kind) =>
    cms(
      "/items/studio_editorial?limit=-1&sort=-updated_at&filter[kind][_eq]=" +
        kind,
      access,
    ).then((r) => r.data);
  return {
    async execute(s, route, method, input) {
      if (route === "access")
        return {
          enabled: true,
          status: "INCLUDED",
          canManage: false,
          source: "jld",
          contactEmail: "contacto@o7digital.com",
        };
      const kind = route.startsWith("maps") ? "map" : "draft",
        key = kind === "map" ? "maps" : "drafts";
      if (method === "GET")
        return {
          [key]: (await rows(s.access, kind)).map((r) => ({
            ...r.data,
            id: r.id,
            revision: r.revision,
          })),
        };
      return locked(async () => {
        if (!isId(input?.id)) invalid();
        const old = (await rows(s.access, kind)).find((r) => r.id === input.id);
        if (route.endsWith("/prepare") && old)
          return { ...old.data, id: old.id, revision: old.revision };
        if ((old?.revision || 0) !== (input.revision || 0))
          throw new MarketingError(
            409,
            "El documento cambió en otra sesión. Guarda una copia o recarga.",
          );
        if (route.endsWith("/delete")) {
          if (!old) throw new MarketingError(404, "Documento no encontrado.");
          await cms("/items/studio_editorial/" + input.id, s.access, "DELETE");
          return { ok: true };
        }
        const data = validateEditorial(kind, input);
        const existing = await rows(s.access, kind);
        if (!old && existing.length >= (kind === "map" ? 50 : 200))
          throw new MarketingError(
            422,
            "Elimina documentos antiguos antes de crear otros.",
          );
        const saved = (
          await cms(
            "/items/studio_editorial" + (old ? "/" + input.id : ""),
            s.access,
            old ? "PATCH" : "POST",
            {
              ...(!old ? { id: input.id } : {}),
              kind,
              data,
              revision: (old?.revision || 0) + 1,
              updated_at: new Date().toISOString(),
            },
          )
        ).data;
        return { ...saved.data, id: saved.id, revision: saved.revision };
      });
    },
  };
}

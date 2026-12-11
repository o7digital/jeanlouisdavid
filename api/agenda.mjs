import { agendaDatabase, agendaStore, validSelection } from "../src/lib/test-agenda.mjs";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const send = (status, body) => res.status(status).json(body);
  if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "dev2") {
    return send(404, { error: "Agenda no disponible." });
  }
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return send(405, { error: "Método no disponible." });
  }
  const url = new URL(req.url, "https://agenda.invalid");
  try {
    if (req.method === "GET") {
      const salon = url.searchParams.get("salon");
      const service = url.searchParams.get("service");
      if (!validSelection(salon, service)) return send(400, { error: "Selecciona un salón y un servicio." });
      const slots = await agendaStore(agendaDatabase()).list(salon, service);
      return send(200, { slots });
    }
    const origins = new Set([process.env.VERCEL_URL,
      "jeanlouisdavid-git-dev2-olivier-steineur.vercel.app"].filter(Boolean).map((host) => `https://${host}`));
    if (!origins.has(req.headers.origin)) return send(403, { error: "Origen no autorizado." });
    if (!/^application\/json\b/.test(req.headers["content-type"] || "")) return send(415, { error: "Se requiere JSON." });
    if (Number(req.headers["content-length"]) > 1024) return send(413, { error: "Solicitud demasiado grande." });
    const { action, id, token } = req.body || {};
    if (!Number.isSafeInteger(id) || id < 1 || !["hold", "release"].includes(action)) {
      return send(400, { error: "Selecciona un horario válido." });
    }
    const store = agendaStore(agendaDatabase());
    if (action === "release") {
      if (typeof token !== "string" || !/^[\w-]{32}$/.test(token)) return send(400, { error: "Clave de bloqueo no válida." });
      const released = await store.release(id, token);
      return released ? send(200, { released }) : send(409, { error: "Este bloqueo ya no está activo." });
    }
    const hold = await store.hold(id);
    return hold ? send(201, { hold }) : send(409, { error: "Este horario ya no está disponible. Elige otro." });
  } catch (error) {
    if (error.code === "22P02" || error.code === "22003") return send(400, { error: "Horario no válido." });
    console.error("JLD test agenda request failed", error.code || error.name);
    return send(503, { error: "La agenda de prueba no está disponible. Intenta de nuevo." });
  }
}

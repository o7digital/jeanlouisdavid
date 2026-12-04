import http from "node:http";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { previewDocument, validateValue, mediaId } from "../content.mjs";
import { createMarketing } from "./marketing.mjs";
import { createEditorial } from "./editorial.mjs";

const here = dirname(fileURLToPath(import.meta.url));
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const idPattern = /^[a-f0-9]{24}$/;
const uuid = /^[a-f0-9-]{36}$/i;
export function createStudioServer(config) {
  if (
    !config.cms ||
    !config.origin ||
    !config.secret ||
    config.secret.length < 32
  )
    throw new Error("Configure CMS, origin and session secret.");
  const key = createHash("sha256").update(config.secret).digest();
  const attempts = new Map();
  let queue = Promise.resolve();
  const locked = (fn) => {
    const task = queue.then(fn);
    queue = task.catch(() => {});
    return task;
  };
  const snapshots = new Map(config.pages.map((p) => [p.id, p]));
  const request = config.fetch || fetch;
  async function cms(path, access, method = "GET", body) {
    const form = body instanceof FormData;
    const response = await request(config.cms + path, {
      method,
      headers: {
        ...(access ? { Authorization: `Bearer ${access}` } : {}),
        ...(body && !form ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok)
      throw new HttpError(
        response.status === 401 ? 401 : response.status === 403 ? 403 : 502,
        response.status === 401
          ? "La sesión ha caducado. Vuelve a entrar."
          : response.status === 403
            ? "Tu cuenta no tiene permiso para esta acción."
            : "No se pudo completar la operación. Inténtalo de nuevo.",
      );
    return response.status === 204 ? {} : await response.json();
  }
  const marketing = createMarketing({
    cms,
    origin: config.origin,
    secret: config.newsletterSecret || config.secret,
    fetcher: request,
  });
  const editorial = createEditorial({ cms, fetcher: request });
  const publicAttempts = new Map();
  const publicOrigin = (origin) =>
    origin === config.origin ||
    [
      "https://www.jeanlouisdavid.com.mx",
      "https://jeanlouisdavid.com.mx",
      "https://jeanlouisdavid-git-dev-olivier-steineur.vercel.app",
    ].includes(origin) ||
    /^https:\/\/jeanlouisdavid-[a-z0-9-]+-olivier-steineur\.vercel\.app$/.test(
      origin || "",
    ) ||
    (!config.secure &&
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || ""));
  function seal(data) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(data), "utf8"),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
      "base64url",
    );
  }
  function session(req) {
    try {
      const raw = (req.headers.cookie || "")
        .split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith("jld_studio="))
        ?.slice(11);
      if (!raw || raw.length > 6000) return null;
      const bytes = Buffer.from(raw, "base64url"),
        cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      cipher.setAuthTag(bytes.subarray(12, 28));
      const data = JSON.parse(
        Buffer.concat([
          cipher.update(bytes.subarray(28)),
          cipher.final(),
        ]).toString(),
      );
      return data.until > Date.now() ? data : null;
    } catch {
      return null;
    }
  }
  function cookie(res, s) {
    const sealed = s ? seal(s) : "";
    if (sealed.length > 3800)
      throw new HttpError(500, "No se pudo guardar la sesión de forma segura.");
    res.setHeader(
      "Set-Cookie",
      `jld_studio=${sealed}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${s ? 28800 : 0}${config.secure ? "; Secure" : ""}`,
    );
  }
  async function identity(req, res) {
    const s = session(req);
    if (!s) throw new HttpError(401, "Inicia sesión para continuar.");
    if (s.expires < Date.now() + 30000) {
      const { data } = await cms("/auth/refresh", null, "POST", {
        refresh_token: s.refresh,
        mode: "json",
      });
      s.access = data.access_token;
      s.refresh = data.refresh_token;
      s.expires = Date.now() + data.expires;
      cookie(res, s);
    }
    return s;
  }
  async function body(req, limit = 250000) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit)
        throw new HttpError(413, "El archivo o contenido es demasiado grande.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  async function json(req, limit) {
    try {
      return JSON.parse((await body(req, limit)).toString());
    } catch (e) {
      if (e.status) throw e;
      throw new HttpError(400, "Solicitud no válida.");
    }
  }
  const send = (res, data, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(data));
  };
  async function page(id, s) {
    if (!idPattern.test(id) || !snapshots.has(id))
      throw new HttpError(404, "Página no encontrada.");
    return (await cms(`/items/site_pages/${id}`, s.access)).data;
  }
  return http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
    );
    try {
      const url = new URL(req.url, "http://localhost"),
        path = url.pathname;
      if (path === "/health") return send(res, { ok: true });
      const publicRoute =
        path.startsWith("/public/") ||
        path.startsWith("/newsletter/") ||
        path.startsWith("/unsubscribe/");
      if (publicRoute) {
        const origin = req.headers.origin;
        if (origin && publicOrigin(origin)) {
          res.setHeader("Access-Control-Allow-Origin", origin);
          res.setHeader("Vary", "Origin");
          res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
          res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        }
        if (req.method === "OPTIONS") {
          if (!publicOrigin(origin))
            throw new HttpError(403, "Origen no autorizado.");
          res.writeHead(204);
          return res.end();
        }
        if (path === "/public/promotions" && req.method === "GET")
          return send(res, {
            promotions: await marketing.publicPromotions(
              config.publicReadToken,
              ["es", "en", "fr"].includes(url.searchParams.get("locale"))
                ? url.searchParams.get("locale")
                : "es",
            ),
          });
        if (path === "/public/newsletter/subscribe" && req.method === "POST") {
          if (!publicOrigin(origin))
            throw new HttpError(403, "Origen no autorizado.");
          const ip = String(
              req.headers["x-forwarded-for"] || req.socket.remoteAddress,
            ).split(",")[0],
            rate = publicAttempts.get(ip) || { count: 0, at: Date.now() };
          if (Date.now() - rate.at > 60000) {
            rate.count = 0;
            rate.at = Date.now();
          }
          if (++rate.count > 10)
            throw new HttpError(
              429,
              "Espera un minuto antes de volver a intentarlo.",
            );
          publicAttempts.set(ip, rate);
          if (publicAttempts.size > 5000)
            for (const [k, v] of publicAttempts)
              if (Date.now() - v.at > 60000) publicAttempts.delete(k);
          return send(
            res,
            await marketing.subscribe(
              config.captureToken,
              await json(req, 10000),
              "website",
            ),
          );
        }
        const newsletter = /^\/newsletter\/([a-f0-9-]{36})$/.exec(path);
        if (newsletter && req.method === "GET") {
          const { html } = await marketing.newsletterHtml(
            config.publicReadToken,
            newsletter[1],
            true,
          );
          res.setHeader(
            "Content-Security-Policy",
            "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
          );
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          return res.end(html);
        }
        const publicMedia = /^\/public\/media\/([a-f0-9-]{36})$/.exec(path);
        if (publicMedia && req.method === "GET") {
          if (
            !(await marketing.publicMediaAllowed(
              config.publicReadToken,
              publicMedia[1],
            ))
          )
            throw new HttpError(404, "Imagen no disponible.");
          const response = await request(
            config.cms + "/assets/" + publicMedia[1],
            {
              headers: { Authorization: "Bearer " + config.publicReadToken },
              signal: AbortSignal.timeout(60000),
            },
          );
          const type = response.headers.get("content-type");
          if (
            !response.ok ||
            !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
              type,
            )
          )
            throw new HttpError(404, "Imagen no disponible.");
          res.writeHead(200, { "Content-Type": type });
          return res.end(Buffer.from(await response.arrayBuffer()));
        }
        const unsubscribe = /^\/unsubscribe\/([a-f0-9.]+)$/.exec(path);
        if (unsubscribe) {
          marketing.verifyUnsubscribe(unsubscribe[1]);
          let complete = false;
          if (req.method === "POST") {
            if (!publicOrigin(origin))
              throw new HttpError(403, "Origen no autorizado.");
            const input = new URLSearchParams(
              (await body(req, 1000)).toString(),
            );
            if (input.get("confirm") !== "yes")
              throw new HttpError(422, "Confirma la baja.");
            await marketing.unsubscribe(config.captureToken, unsubscribe[1]);
            complete = true;
          } else if (req.method !== "GET")
            throw new HttpError(405, "Método no permitido.");
          res.setHeader(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
          );
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          return res.end(
            `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Newsletter · Jean Louis David</title><body style="font:18px/1.6 Arial;padding:40px;max-width:620px;margin:auto"><h1>Jean Louis David México</h1>${complete ? "<p>Ya no recibirás nuestra newsletter.</p>" : `<p>Confirma que deseas dejar de recibir nuestra newsletter.</p><form method="POST"><input type="hidden" name="confirm" value="yes"><button type="submit">Confirmar baja</button></form>`}</body></html>`,
          );
        }
        throw new HttpError(404, "No encontrado.");
      }
      if (!["GET", "HEAD"].includes(req.method)) {
        if (req.headers.origin !== config.origin)
          throw new HttpError(403, "Origen no autorizado.");
        if (
          path !== "/api/media" &&
          !/^application\/json\b/.test(req.headers["content-type"] || "")
        )
          throw new HttpError(415, "Utiliza JSON.");
      }
      if (path === "/api/login" && req.method === "POST") {
        const { email, password } = await json(req);
        if (
          typeof email !== "string" ||
          typeof password !== "string" ||
          email.length > 254 ||
          password.length > 256
        )
          throw new HttpError(400, "Revisa el correo y la contraseña.");
        const ip = (
          req.headers["x-forwarded-for"] ||
          req.socket.remoteAddress ||
          ""
        ).split(",")[0];
        const rate = attempts.get(ip) || { count: 0, since: Date.now() };
        if (Date.now() - rate.since > 15 * 60000) {
          rate.count = 0;
          rate.since = Date.now();
        }
        if (rate.count >= 8)
          throw new HttpError(429, "Demasiados intentos. Espera 15 minutos.");
        rate.count++;
        attempts.set(ip, rate);
        if (attempts.size > 5000)
          for (const [k, v] of attempts)
            if (Date.now() - v.since > 15 * 60000) attempts.delete(k);
        let data;
        try {
          ({ data } = await cms("/auth/login", null, "POST", {
            email,
            password,
            mode: "json",
          }));
        } catch {
          throw new HttpError(401, "Correo o contraseña incorrectos.");
        }
        const me = (
          await cms("/users/me?fields=id,email,first_name", data.access_token)
        ).data;
        // Check the actual user's editorial rights before creating a Studio session.
        await cms("/items/site_pages?limit=1&fields=id", data.access_token);
        cookie(res, {
          access: data.access_token,
          refresh: data.refresh_token,
          expires: Date.now() + data.expires,
          until: Date.now() + 8 * 3600000,
          name: me.first_name || me.email,
        });
        attempts.delete(ip);
        return send(res, { ok: true });
      }
      if (path === "/api/logout" && req.method === "POST") {
        const s = session(req);
        if (s?.mail) await marketing.disconnect(s);
        if (s)
          await cms("/auth/logout", null, "POST", {
            refresh_token: s.refresh,
          }).catch(() => {});
        cookie(res, null);
        return send(res, { ok: true });
      }
      const files = {
        "/": "index.html",
        "/app.js": "app.js",
        "/styles.css": "styles.css",
        "/editor-frame.js": "editor-frame.js",
        "/marketing-ui.js": "marketing-ui.js",
        "/marketing.css": "marketing.css",
        "/mindmap.js": "mindmap.js",
        "/mindmap.css": "mindmap.css",
      };
      if (files[path] && req.method === "GET") {
        const type = path.endsWith(".js")
          ? "application/javascript"
          : path.endsWith(".css")
            ? "text/css"
            : "text/html";
        res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
        return res.end(await readFile(join(here, "public", files[path])));
      }
      const s = await identity(req, res);
      if (path === "/api/session" && req.method === "GET")
        return send(res, {
          name: s.name,
          preview: config.preview,
          production: "https://www.jeanlouisdavid.com.mx/",
        });
      const editorialRoute =
        /^\/api\/editorial\/(access|maps(?:\/delete)?|drafts(?:\/(?:prepare|delete))?)$/.exec(
          path,
        );
      if (editorialRoute) {
        const route = editorialRoute[1];
        if (
          !(
            (req.method === "GET" &&
              ["access", "maps", "drafts"].includes(route)) ||
            (req.method === "POST" && route !== "access")
          )
        )
          throw new HttpError(405, "Método no permitido.");
        return send(
          res,
          await editorial.execute(
            s,
            route,
            req.method,
            req.method === "POST" ? await json(req, 600000) : undefined,
          ),
        );
      }
      const marketingRoute =
        /^\/api\/(promotions|newsletters)(?:\/([a-f0-9-]{36}))?(?:\/(publish|unpublish|delete|preview|export|send))?$/.exec(
          path,
        );
      if (marketingRoute) {
        const [, kind, id, action] = marketingRoute;
        if (!id && req.method === "GET")
          return send(res, await marketing.list(kind, s.access));
        if (!id && req.method === "POST")
          return send(
            res,
            await marketing.save(kind, s.access, await json(req, 150000)),
          );
        if (
          id &&
          req.method === "POST" &&
          ["publish", "unpublish", "delete"].includes(action)
        ) {
          const input = { ...(await json(req)), id };
          return send(
            res,
            await marketing[action === "delete" ? "remove" : action](
              kind,
              s.access,
              input,
            ),
          );
        }
        if (
          id &&
          kind === "newsletters" &&
          req.method === "GET" &&
          ["preview", "export"].includes(action)
        ) {
          const { html } = await marketing.newsletterHtml(
            s.access,
            id,
            action === "export",
          );
          res.setHeader(
            "Content-Security-Policy",
            "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'",
          );
          if (action === "export")
            res.setHeader(
              "Content-Disposition",
              'attachment; filename="jld-newsletter.html"',
            );
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          return res.end(
            action === "preview"
              ? html.replaceAll(
                  config.origin + "/public/media/",
                  config.origin + "/media/",
                )
              : html,
          );
        }
        if (
          id &&
          kind === "newsletters" &&
          action === "send" &&
          req.method === "POST"
        )
          return send(
            res,
            await marketing.send(s.access, s, { ...(await json(req)), id }),
          );
        throw new HttpError(405, "Método no permitido.");
      }
      if (path === "/api/subscribers" && req.method === "GET")
        return send(res, await marketing.subscribers(s.access));
      if (path === "/api/subscribers" && req.method === "POST")
        return send(
          res,
          await marketing.subscribe(s.access, await json(req, 10000), "studio"),
        );
      if (path === "/api/newsletter/mail" && req.method === "GET")
        return send(res, await marketing.connection(s));
      if (path === "/api/newsletter/mail/connect" && req.method === "POST") {
        const result = await marketing.connect(s, await json(req));
        cookie(res, s);
        return send(res, result);
      }
      if (path === "/api/newsletter/mail/disconnect" && req.method === "POST") {
        const result = await marketing.disconnect(s);
        cookie(res, s);
        return send(res, result);
      }
      if (path === "/api/pages" && req.method === "GET") {
        const data = (
          await cms(
            "/items/site_pages?limit=-1&sort=path&fields=id,path,locale,title,revision,draft",
            s.access,
          )
        ).data;
        return send(
          res,
          data.map((p) => {
            const image = snapshots
              .get(p.id)
              ?.entries.find(
                (e) =>
                  e.kind === "image" &&
                  !/logo|favicon|36x36|80x80/i.test(e.value),
              );
            return {
              ...p,
              draft: Object.keys(p.draft || {}).length,
              thumbnail:
                image && image.value.startsWith("/")
                  ? mediaId(image.value)
                  : null,
            };
          }),
        );
      }
      const match = /^\/api\/pages\/([a-f0-9]{24})(\/publish|\/discard)?$/.exec(
        path,
      );
      if (match) {
        const id = match[1],
          action = match[2];
        if (req.method === "GET" && !action) {
          const row = await page(id, s);
          return send(res, { ...row, entries: snapshots.get(id).entries });
        }
        if (
          (req.method === "PATCH" && !action) ||
          (req.method === "POST" && action)
        ) {
          const input = await json(req);
          return await locked(async () => {
            const row = await page(id, s);
            if (input.revision !== row.revision)
              throw new HttpError(
                409,
                "Alguien ha modificado esta página. Recárgala antes de guardar.",
              );
            const draft = { ...row.draft },
              published = { ...row.published };
            if (action === "/publish") Object.assign(published, draft);
            else if (!action) {
              if (
                !input.changes ||
                typeof input.changes !== "object" ||
                Array.isArray(input.changes)
              )
                throw new HttpError(400, "Cambios no válidos.");
              for (const [k, v] of Object.entries(input.changes)) {
                const entry = snapshots
                  .get(id)
                  .entries.find((e) => e.key === k);
                if (!entry)
                  throw new HttpError(
                    400,
                    "El campo no pertenece a esta página.",
                  );
                try {
                  draft[k] = validateValue(entry, v);
                } catch (e) {
                  throw new HttpError(422, e.message);
                }
              }
            }
            const updated = (
              await cms(`/items/site_pages/${id}`, s.access, "PATCH", {
                draft: action ? {} : draft,
                published,
                revision: row.revision + 1,
              })
            ).data;
            return send(res, {
              revision: updated.revision,
              draft: updated.draft,
              published: updated.published,
              needsRebuild: action === "/publish",
            });
          });
        }
      }
      if (path === "/api/rebuild" && req.method === "POST") {
        if (!config.hook)
          throw new HttpError(
            503,
            "La actualización de la vista previa aún no está configurada.",
          );
        const response = await request(config.hook, {
          method: "POST",
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok)
          throw new HttpError(
            502,
            "Los cambios están guardados. No se pudo iniciar el build; puedes reintentarlo.",
          );
        const rows = (
          await cms("/items/site_pages?limit=-1&fields=id,published", s.access)
        ).data;
        const revision = createHash("sha256")
          .update(
            JSON.stringify(
              rows
                .map((r) => ({ id: r.id, published: r.published }))
                .sort((a, b) => a.id.localeCompare(b.id)),
            ),
          )
          .digest("hex");
        return send(res, {
          revision,
          message: "Actualización iniciada. Espera unos minutos.",
        });
      }
      if (path === "/api/publication" && req.method === "GET") {
        if (!config.preview) return send(res, { ready: false });
        const response = await request(
          new URL("/site-version.json", config.preview),
          {
            headers: config.bypass
              ? { "x-vercel-protection-bypass": config.bypass }
              : {},
            signal: AbortSignal.timeout(15000),
          },
        );
        if (!response.ok) return send(res, { ready: false });
        const data = await response.json().catch(() => ({}));
        return send(res, {
          ready: !!data.revision,
          revision: data.revision || null,
          builtAt: data.builtAt || null,
        });
      }
      if (path === "/api/media" && req.method === "GET")
        return send(
          res,
          (
            await cms(
              "/files?limit=200&sort=-uploaded_on&filter[type][_starts_with]=image/&fields=id,title,type,width,height",
              s.access,
            )
          ).data,
        );
      if (path === "/api/media" && req.method === "POST") {
        const bytes = await body(req, 10 * 1024 * 1024),
          type = req.headers["content-type"];
        const valid =
          (type === "image/jpeg" &&
            bytes[0] === 255 &&
            bytes[1] === 216 &&
            bytes[2] === 255) ||
          (type === "image/png" &&
            bytes
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
          (type === "image/webp" &&
            bytes.subarray(0, 4).toString() === "RIFF" &&
            bytes.subarray(8, 12).toString() === "WEBP");
        if (!valid)
          throw new HttpError(
            422,
            "Selecciona una imagen JPG, PNG o WebP de menos de 10 MB.",
          );
        const form = new FormData();
        let title = "Imagen";
        try {
          title = decodeURIComponent(
            (req.headers["x-file-name"] || title).toString(),
          ).slice(0, 150);
        } catch {
          throw new HttpError(422, "El nombre del archivo no es válido.");
        }
        form.set("title", title);
        form.set(
          "file",
          new Blob([bytes], { type }),
          "imagen." +
            { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[
              type
            ],
        );
        return send(
          res,
          (await cms("/files", s.access, "POST", form)).data,
          201,
        );
      }
      const asset =
        /^\/site-assets\/(?:(_astro\/[a-zA-Z0-9._-]+\.(?:css|woff2?|ttf))|(marketing-site\.css))$/.exec(
          path,
        );
      if (asset && req.method === "GET") {
        let bytes;
        try {
          bytes = await readFile(join(here, "assets", asset[1] || asset[2]));
        } catch {
          throw new HttpError(404, "Recurso no disponible.");
        }
        if ((asset[1] || asset[2]).endsWith(".css"))
          bytes = Buffer.from(
            bytes
              .toString()
              .replace(
                /url\(\s*(["']?)(\/wp-(?:content|includes)\/[^)]*?)\1\s*\)/g,
                "url($1https://www.jeanlouisdavid.com.mx$2$1)",
              ),
          );
        res.writeHead(200, {
          "Content-Type": (asset[1] || asset[2]).endsWith(".css")
            ? "text/css; charset=utf-8"
            : "font/woff2",
        });
        return res.end(bytes);
      }
      const media = /^\/media\/([a-f0-9-]{36})$/.exec(path);
      if (media && uuid.test(media[1]) && req.method === "GET") {
        const response = await request(
          `${config.cms}/assets/${media[1]}${url.search}`,
          {
            headers: { Authorization: `Bearer ${s.access}` },
            signal: AbortSignal.timeout(60000),
          },
        );
        if (!response.ok) throw new HttpError(404, "Imagen no disponible.");
        const type = response.headers.get("content-type");
        if (
          !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(type)
        )
          throw new HttpError(415, "Formato no admitido.");
        res.writeHead(200, { "Content-Type": type });
        return res.end(Buffer.from(await response.arrayBuffer()));
      }
      const preview = /^\/preview\/([a-f0-9]{24})$/.exec(path);
      if (preview && req.method === "GET") {
        const row = await page(preview[1], s),
          source = snapshots.get(row.id);
        const changes =
          url.searchParams.get("published") === "1"
            ? row.published
            : { ...row.published, ...row.draft };
        const html = previewDocument(
          source.html,
          changes,
          "https://www.jeanlouisdavid.com.mx" + source.path,
          (value) =>
            value.startsWith("directus://")
              ? config.origin + "/media/" + value.slice(11)
              : value,
          config.origin,
        );
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; script-src 'self'; style-src 'unsafe-inline' https:; img-src 'self' https: data:; font-src https: data:; connect-src 'self'; frame-ancestors 'self'; base-uri https://www.jeanlouisdavid.com.mx; form-action 'none'",
        );
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(html);
      }
      throw new HttpError(404, "No encontrado.");
    } catch (error) {
      send(
        res,
        {
          error: error.status
            ? error.message
            : "No se pudo completar la operación.",
        },
        error.status || 500,
      );
      if (!error.status) console.error("Studio request failed:", error.message);
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pages = JSON.parse(
    await readFile(new URL("../.snapshot/pages.json", import.meta.url), "utf8"),
  );
  const server = createStudioServer({
    cms: process.env.DIRECTUS_URL,
    secret: process.env.STUDIO_SESSION_SECRET,
    origin: process.env.STUDIO_ORIGIN,
    secure: process.env.NODE_ENV === "production",
    preview: process.env.STUDIO_PREVIEW_URL,
    hook: process.env.VERCEL_PREVIEW_DEPLOY_HOOK,
    bypass: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
    publicReadToken: process.env.JLD_PUBLIC_READ_TOKEN,
    captureToken: process.env.NEWSLETTER_CAPTURE_TOKEN,
    newsletterSecret: process.env.NEWSLETTER_SECRET,
    pages,
  });
  server.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () =>
    console.log("JLD Studio listening."),
  );
}

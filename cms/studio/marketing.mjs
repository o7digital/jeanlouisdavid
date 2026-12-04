import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { parseFragment } from "parse5";
import { safeUrl } from "../content.mjs";

export class MarketingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (message) => {
  throw new MarketingError(422, message);
};
export const isId = (value) =>
  typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);
export const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function text(value, max, required = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim())
  )
    fail("Revisa los textos y campos obligatorios.");
  return value.trim();
}
function url(value) {
  if (value === "") return "";
  if (!safeUrl(value) || value.startsWith("#"))
    fail("Utiliza un enlace HTTPS, interno, mailto o tel válido.");
  return value;
}
function image(value) {
  if (!value) return "";
  if (isId(value)) return value;
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && !u.username && !u.password) return u.href;
  } catch {}
  fail("Selecciona una imagen válida.");
}
export function richHtml(input) {
  if (typeof input !== "string" || input.length > 80000)
    fail("El contenido es demasiado largo.");
  const allowed = new Set([
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "h2",
    "h3",
    "ul",
    "ol",
    "li",
    "blockquote",
    "a",
  ]);
  const visit = (node) => {
    if (node.nodeName === "#text") return escape(node.value);
    if (
      [
        "script",
        "style",
        "iframe",
        "object",
        "svg",
        "math",
        "template",
      ].includes(node.tagName)
    )
      return "";
    const content = (node.childNodes || []).map(visit).join("");
    if (!allowed.has(node.tagName)) return content;
    if (node.tagName === "br") return "<br>";
    const href = node.attrs?.find((a) => a.name === "href")?.value;
    return (
      "<" +
      node.tagName +
      (node.tagName === "a" && href && safeUrl(href)
        ? ` href="${escape(href)}" rel="noopener"`
        : "") +
      ">" +
      content +
      "</" +
      node.tagName +
      ">"
    );
  };
  return parseFragment(input).childNodes.map(visit).join("");
}
export function validatePromotion(input) {
  if (
    !input ||
    !["es", "en", "fr"].includes(input.locale) ||
    !["promotion", "offer"].includes(input.kind)
  )
    fail("Revisa el idioma y el tipo de oferta.");
  const date = (value) => {
    if (!value) return "";
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value + "T12:00:00Z")) ||
      new Date(value + "T12:00:00Z").toISOString().slice(0, 10) !== value
    )
      fail("Fecha no válida.");
    return value;
  };
  const starts = date(input.starts_on),
    ends = date(input.ends_on);
  if (starts && ends && starts > ends)
    fail("La fecha de fin debe ser posterior al inicio.");
  const money = (value) => {
    if (value === "" || value === null || value === undefined) return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 10000000) fail("Precio no válido.");
    return n;
  };
  const original = money(input.original_price),
    price = money(input.price);
  if (original !== null && price !== null && price > original)
    fail("El precio promocional no puede superar el precio original.");
  return {
    title: text(input.title, 160, true),
    locale: input.locale,
    kind: input.kind,
    summary: text(input.summary || "", 500),
    html: richHtml(input.html || ""),
    image: image(input.image),
    starts_on: starts,
    ends_on: ends,
    price,
    original_price: original,
    coupon: text(input.coupon || "", 60),
    terms: text(input.terms || "", 3000),
    location: text(input.location || "all", 150),
    cta_label: text(input.cta_label || "Reservar cita", 100),
    cta_url: url(input.cta_url || "https://wa.me/525591856623"),
    featured: input.featured === true,
  };
}
export function validateNewsletter(input) {
  if (
    !input ||
    !["es", "en", "fr"].includes(input.locale) ||
    /[\r\n]/.test(input.subject || "") ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month || "")
  )
    fail("Selecciona un mes e idioma válidos.");
  const ids = input.promotion_ids || [];
  if (!Array.isArray(ids) || ids.length > 12 || ids.some((id) => !isId(id)))
    fail("Selecciona hasta 12 promociones.");
  return {
    title: text(input.title, 160, true),
    month: input.month,
    locale: input.locale,
    subject: text(input.subject || "", 160),
    preheader: text(input.preheader || "", 180),
    headline: text(input.headline || input.title, 180),
    html: richHtml(input.html || ""),
    hero: image(input.hero),
    cta_label: text(input.cta_label || "Reservar cita", 100),
    cta_url: url(input.cta_url || "https://wa.me/525591856623"),
    promotion_ids: [...new Set(ids)],
  };
}
export function mexicoDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function activePromotion(p, now = new Date()) {
  const today = mexicoDate(now);
  return (
    (!p.starts_on || p.starts_on <= today) && (!p.ends_on || p.ends_on >= today)
  );
}
export const mediaUrl = (id, origin) =>
  !id ? "" : isId(id) ? `${origin}/public/media/${id}` : id;
export function renderNewsletter(newsletter, promotions, origin, unsubscribe) {
  const p = newsletter,
    cta = p.cta_url?.startsWith("/")
      ? "https://www.jeanlouisdavid.com.mx" + p.cta_url
      : p.cta_url;
  const cards = promotions
    .map((row) => {
      const offer = row.payload || row;
      return `<tr><td style="padding:24px 32px;border-top:1px solid #deded7">${offer.image ? `<img src="${escape(mediaUrl(offer.image, origin))}" width="536" alt="${escape(offer.title)}" style="width:100%;height:auto;display:block;margin-bottom:16px">` : ""}<h2 style="font:600 24px Arial;margin:0 0 12px">${escape(offer.title)}</h2><p>${escape(offer.summary)}</p>${offer.price !== null ? `<p style="font-size:22px">${offer.original_price !== null ? `<s style="font-size:16px;color:#777">$${escape(offer.original_price)} MXN</s> ` : ""}<strong>$${escape(offer.price)} MXN</strong></p>` : ""}${offer.coupon ? `<p>Código: <strong>${escape(offer.coupon)}</strong></p>` : ""}<p style="font-size:12px;color:#666">${escape(offer.terms)}</p><a href="${escape(offer.cta_url?.startsWith("/") ? "https://www.jeanlouisdavid.com.mx" + offer.cta_url : offer.cta_url)}">${escape(offer.cta_label)}</a></td></tr>`;
    })
    .join("");
  return `<!doctype html><html lang="${p.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(p.subject || p.title)}</title></head><body style="margin:0;background:#f2f2ef;color:#202020;font:16px/1.6 Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden">${escape(p.preheader)}</div><table role="presentation" width="100%"><tr><td align="center" style="padding:32px 12px"><table role="presentation" width="600" style="width:100%;max-width:600px;background:white;border-collapse:collapse"><tr><td style="padding:28px 32px;background:#191e1a;color:white;font:700 25px Arial;letter-spacing:-1px">JEAN LOUIS DAVID <span style="font-size:11px;letter-spacing:2px;display:block;margin-top:8px">MÉXICO · ${escape(p.month)}</span></td></tr>${p.hero ? `<tr><td><img width="600" style="display:block;width:100%;height:auto" src="${escape(mediaUrl(p.hero, origin))}" alt="${escape(p.headline)}"></td></tr>` : ""}<tr><td style="padding:32px"><h1 style="font:600 34px/1.15 Arial;margin:0 0 24px">${escape(p.headline)}</h1><div>${richHtml(p.html || "")}</div>${cta ? `<p style="margin-top:28px"><a href="${escape(cta)}" style="background:#006d51;color:white;padding:13px 22px;text-decoration:none;display:inline-block">${escape(p.cta_label)}</a></p>` : ""}</td></tr>${cards}<tr><td style="padding:28px 32px;border-top:1px solid #ddd;color:#697166;font-size:12px">Jean Louis David México · Santa Fe y Polanco<br><a href="https://www.jeanlouisdavid.com.mx/">jeanlouisdavid.com.mx</a> · <a href="https://www.jeanlouisdavid.com.mx/privacidad/">Privacidad</a>${unsubscribe ? `<br><a href="${escape(unsubscribe)}">Dejar de recibir estos correos</a>` : ""}</td></tr></table></td></tr></table></body></html>`;
}

export function createMarketing({
  cms,
  origin,
  secret,
  fetcher = fetch,
  now = () => new Date(),
}) {
  let queue = Promise.resolve();
  const locked = (fn) => {
    const task = queue.then(fn);
    queue = task.catch(() => {});
    return task;
  };
  const table = (kind) =>
    kind === "promotions"
      ? "studio_promotions"
      : kind === "newsletters"
        ? "studio_newsletters"
        : fail("Colección no válida.");
  const rows = (collection, access, extra = "") =>
    cms(`/items/${collection}?limit=-1${extra}`, access).then((r) => r.data);
  const get = async (collection, id, access) => {
    if (!isId(id)) throw new MarketingError(404, "Registro no encontrado.");
    const found = (await rows(collection, access, `&filter[id][_eq]=${id}`))[0];
    if (!found) throw new MarketingError(404, "Registro no encontrado.");
    return found;
  };
  const upsert = async (collection, id, access, value) => {
    const old = (
      await rows(collection, access, `&filter[id][_eq]=${id}&fields=id`)
    )[0];
    return (
      await cms(
        "/items/" + collection + (old ? "/" + id : ""),
        access,
        old ? "PATCH" : "POST",
        { ...(!old ? { id } : {}), ...value },
      )
    ).data;
  };
  return {
    rows,
    get,
    async list(kind, access) {
      const collection = table(kind),
        publicTable =
          kind === "promotions"
            ? "public_promotions"
            : "newsletter_publications";
      const [drafts, published] = await Promise.all([
        rows(collection, access),
        rows(publicTable, access),
      ]);
      return drafts
        .map((row) => ({
          ...row,
          publication: published.find((p) => p.id === row.id) || null,
        }))
        .sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
    },
    save(kind, access, input) {
      return locked(async () => {
        const collection = table(kind),
          id = input.id || randomUUID();
        if (!isId(id)) fail("Identificador no válido.");
        const previous = (
          await rows(collection, access, `&filter[id][_eq]=${id}`)
        )[0];
        if ((previous?.revision || 0) !== input.revision)
          throw new MarketingError(
            409,
            "El registro cambió en otra sesión. Recárgalo antes de guardar.",
          );
        const payload =
          kind === "promotions"
            ? validatePromotion(input.payload)
            : validateNewsletter(input.payload);
        const value = {
          revision: (previous?.revision || 0) + 1,
          title: payload.title,
          locale: payload.locale,
          payload,
          updated_at: now().toISOString(),
        };
        return upsert(collection, id, access, value);
      });
    },
    publish(kind, access, input) {
      return locked(async () => {
        const row = await get(table(kind), input.id, access);
        if (row.revision !== input.revision)
          throw new MarketingError(
            409,
            "Guarda y revisa la versión actual antes de publicar.",
          );
        let payload = row.payload;
        if (kind === "newsletters") {
          if (!payload.subject || !payload.html.replace(/<[^>]+>/g, "").trim())
            fail("Añade el asunto y el contenido de la newsletter.");
          const offers = (await rows("public_promotions", access)).filter((p) =>
            payload.promotion_ids.includes(p.id),
          );
          if (offers.length !== payload.promotion_ids.length)
            fail("Publica primero las promociones seleccionadas.");
          payload = {
            ...payload,
            offers: offers.map((p) => ({ id: p.id, payload: p.payload })),
          };
        }
        return upsert(
          kind === "promotions"
            ? "public_promotions"
            : "newsletter_publications",
          row.id,
          access,
          {
            revision: row.revision,
            title: row.title,
            locale: row.locale,
            payload,
            published_at: now().toISOString(),
          },
        );
      });
    },
    unpublish(kind, access, input) {
      return locked(async () => {
        const row = await get(table(kind), input.id, access);
        if (row.revision !== input.revision)
          throw new MarketingError(409, "El registro cambió. Recárgalo.");
        const collection =
          kind === "promotions"
            ? "public_promotions"
            : "newsletter_publications";
        const found = (
          await rows(collection, access, `&filter[id][_eq]=${row.id}&fields=id`)
        )[0];
        if (found)
          await cms("/items/" + collection + "/" + row.id, access, "DELETE");
        return { ok: true };
      });
    },
    async remove(kind, access, input) {
      return locked(async () => {
        const row = await get(table(kind), input.id, access);
        if (row.revision !== input.revision)
          throw new MarketingError(409, "El registro cambió. Recárgalo.");
        const published = await rows(
          kind === "promotions"
            ? "public_promotions"
            : "newsletter_publications",
          access,
          `&filter[id][_eq]=${row.id}&fields=id`,
        );
        if (published.length)
          fail("Retira la publicación antes de eliminar el borrador.");
        await cms("/items/" + table(kind) + "/" + row.id, access, "DELETE");
        return { ok: true };
      });
    },
    async publicPromotions(access, locale) {
      return (await rows("public_promotions", access))
        .filter(
          (row) => row.locale === locale && activePromotion(row.payload, now()),
        )
        .map((row) => ({
          id: row.id,
          revision: row.revision,
          ...validatePromotion(row.payload),
          image: mediaUrl(row.payload.image, origin),
        }))
        .sort(
          (a, b) =>
            Number(b.featured) - Number(a.featured) ||
            a.title.localeCompare(b.title),
        );
    },
    async newsletterHtml(access, id, published = false, unsubscribe) {
      const row = await get(
        published ? "newsletter_publications" : "studio_newsletters",
        id,
        access,
      );
      const offers = published
        ? row.payload.offers || []
        : (await rows("public_promotions", access)).filter((p) =>
            row.payload.promotion_ids.includes(p.id),
          );
      return {
        row,
        html: renderNewsletter(row.payload, offers, origin, unsubscribe),
      };
    },
    async publicMediaAllowed(access, id) {
      const [offers, letters] = await Promise.all([
        rows("public_promotions", access),
        rows("newsletter_publications", access),
      ]);
      return (
        offers.some((p) => p.payload.image === id) ||
        letters.some(
          (p) =>
            p.payload.hero === id ||
            p.payload.offers?.some((o) => o.payload.image === id),
        )
      );
    },
    subscriberId(email) {
      return createHmac("sha256", secret)
        .update(email.trim().toLowerCase())
        .digest("hex")
        .slice(0, 32);
    },
    async subscribe(access, input, source = "website") {
      if (
        typeof input.email !== "string" ||
        input.email.length > 254 ||
        !/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(input.email) ||
        input.consent !== true
      )
        fail("Introduce un correo válido y acepta recibir la newsletter.");
      if (input.website) return { ok: true };
      const email = input.email.trim().toLowerCase(),
        id = createHmac("sha256", secret)
          .update(email)
          .digest("hex")
          .slice(0, 32);
      const existing = (
        await rows("newsletter_subscribers", access, `&filter[id][_eq]=${id}`)
      )[0];
      const payload = {
        email,
        name: text(input.name || "", 150),
        locale: ["es", "en", "fr"].includes(input.locale) ? input.locale : "es",
        subscribed: true,
        consent_at: now().toISOString(),
        consent_version: "jld-newsletter-v1",
        source,
        unsubscribed_at: null,
      };
      if (existing)
        await cms(
          "/items/newsletter_subscribers/" + id,
          access,
          "PATCH",
          payload,
        );
      else
        await cms("/items/newsletter_subscribers", access, "POST", {
          id,
          ...payload,
        });
      return { ok: true };
    },
    unsubscribeToken(id) {
      return `${id}.${createHmac("sha256", secret)
        .update("unsubscribe:" + id)
        .digest("hex")}`;
    },
    verifyUnsubscribe(token) {
      if (
        typeof token !== "string" ||
        !/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token)
      )
        fail("Enlace no válido.");
      const [id, signature] = token.split(".");
      const expected = createHmac("sha256", secret)
        .update("unsubscribe:" + id)
        .digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, "hex")))
        fail("Enlace no válido.");
      return id;
    },
    async unsubscribe(access, token) {
      const id = this.verifyUnsubscribe(token);
      await cms("/items/newsletter_subscribers/" + id, access, "PATCH", {
        subscribed: false,
        unsubscribed_at: now().toISOString(),
      });
      return { ok: true };
    },
    async subscribers(access) {
      return rows("newsletter_subscribers", access);
    },
    async connection(s) {
      if (!s.mail) return { connected: false };
      try {
        const r = await fetcher("https://one.o7digitalgroup.com/api/me", {
          headers: { Cookie: s.mail.cookie, "x-olivia-csrf": s.mail.csrf },
          signal: AbortSignal.timeout(20000),
          redirect: "error",
        });
        if (!r.ok) return { connected: false };
        const p = await r.json();
        return { connected: p.authenticated === true, email: p.user?.email };
      } catch {
        return { connected: false };
      }
    },
    async connect(s, input) {
      if (
        typeof input.email !== "string" ||
        typeof input.password !== "string" ||
        input.password.length > 1024 ||
        input.privacyAccepted !== true
      )
        fail("Revisa el correo, contraseña y aviso de privacidad.");
      const r = await fetcher("https://one.o7digitalgroup.com/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: input.email,
          password: input.password,
          privacyAccepted: true,
          privacyVersion: "2026-08-27",
        }),
        signal: AbortSignal.timeout(30000),
        redirect: "error",
      });
      const p = await r.json().catch(() => ({}));
      if (!r.ok)
        throw new MarketingError(
          422,
          "No se pudo conectar el buzón. Revisa tus credenciales de Olivia One.",
        );
      const cookies = r.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .filter((c) =>
          /^(?:__Host-olivia_session|olivia_session|olivia_csrf)=/.test(c),
        );
      if (
        !cookies.some((c) =>
          /^(?:__Host-olivia_session|olivia_session)=/.test(c),
        ) ||
        !cookies.some((c) => c.startsWith("olivia_csrf=")) ||
        typeof p.csrfToken !== "string"
      )
        throw new MarketingError(
          502,
          "No se pudo confirmar la sesión del buzón.",
        );
      s.mail = {
        cookie: cookies.join("; "),
        csrf: p.csrfToken,
        email: p.user?.email,
      };
      return { connected: true, email: p.user?.email };
    },
    async disconnect(s) {
      if (s.mail)
        await fetcher("https://one.o7digitalgroup.com/api/auth/logout", {
          method: "POST",
          headers: {
            Cookie: s.mail.cookie,
            "x-olivia-csrf": s.mail.csrf,
            "Content-Type": "application/json",
          },
          body: "{}",
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        }).catch(() => {});
      delete s.mail;
      return { connected: false };
    },
    send(access, s, input) {
      return locked(async () => {
        if (!s.mail)
          throw new MarketingError(
            409,
            "Conecta tu buzón Olivia One antes de enviar.",
          );
        if (
          input.confirm !== true ||
          !Array.isArray(input.subscriberIds) ||
          !input.subscriberIds.length ||
          input.subscriberIds.length > 100
        )
          fail("Revisa y confirma la selección de hasta 100 suscriptores.");
        const { row } = await this.newsletterHtml(access, input.id, true);
        const draft = await get("studio_newsletters", input.id, access);
        if (row.revision !== input.revision || draft.revision !== row.revision)
          throw new MarketingError(
            409,
            "La newsletter cambió. Revisa y guarda la versión actual.",
          );
        if (!row.payload.subject) fail("Añade el asunto de la newsletter.");
        const subscribers = await rows("newsletter_subscribers", access);
        const audience = [...new Set(input.subscriberIds)].map((id) =>
          subscribers.find((r) => r.id === id && r.subscribed),
        );
        if (audience.some((r) => !r))
          fail("La selección incluye contactos sin consentimiento activo.");
        const deliveries = [];
        for (const subscriber of audience) {
          const current = (
            await rows(
              "newsletter_subscribers",
              access,
              `&filter[id][_eq]=${subscriber.id}`,
            )
          )[0];
          if (!current?.subscribed) {
            deliveries.push({
              subscriberId: subscriber.id,
              status: "unsubscribed",
              skipped: true,
            });
            continue;
          }
          const id = createHash("sha256")
            .update(row.id + ":" + row.revision + ":" + subscriber.id)
            .digest("hex")
            .slice(0, 32);
          const old = (
            await rows("newsletter_dispatch", access, `&filter[id][_eq]=${id}`)
          )[0];
          if (old) {
            deliveries.push({
              subscriberId: subscriber.id,
              status: old.status,
              skipped: true,
            });
            continue;
          }
          const record = {
            id,
            campaign_id: row.id,
            subscriber_id: subscriber.id,
            revision: row.revision,
            status: "pending",
            attempted_at: now().toISOString(),
          };
          await cms("/items/newsletter_dispatch", access, "POST", record);
          const unsubscribe =
            origin + "/unsubscribe/" + this.unsubscribeToken(subscriber.id);
          const html = renderNewsletter(
            row.payload,
            row.payload.offers || [],
            origin,
            unsubscribe,
          );
          let status = "unknown";
          try {
            const r = await fetcher(
              "https://one.o7digitalgroup.com/api/mail/send",
              {
                method: "POST",
                redirect: "error",
                headers: {
                  Cookie: s.mail.cookie,
                  "x-olivia-csrf": s.mail.csrf,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  to: subscriber.email,
                  cc: "",
                  bcc: "",
                  subject: row.payload.subject,
                  body:
                    row.payload.html.replace(/<[^>]+>/g, " ") +
                    "\n" +
                    unsubscribe,
                  html,
                  attachments: [],
                }),
                signal: AbortSignal.timeout(60000),
              },
            );
            const result = await r.json().catch(() => ({}));
            if (
              r.ok &&
              result.status === "sent" &&
              typeof result.id === "string"
            )
              status = "sent";
          } catch {}
          await cms("/items/newsletter_dispatch/" + id, access, "PATCH", {
            status,
          });
          deliveries.push({ subscriberId: subscriber.id, status });
          if (status === "unknown") break;
        }
        return {
          deliveries,
          confirmed: deliveries.every((d) => d.status === "sent"),
        };
      });
    },
  };
}

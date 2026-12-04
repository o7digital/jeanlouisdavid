import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createMarketing,
  activePromotion,
  validatePromotion,
  richHtml,
} from "./marketing.mjs";
import { createEditorial, validateEditorial } from "./editorial.mjs";

export function fixture() {
  const stores = new Map();
  const cms = async (path, access, method = "GET", body) => {
    const u = new URL(path, "https://cms.test"),
      [, root, collection, id] = u.pathname.split("/");
    assert.equal(root, "items");
    const store = stores.get(collection) || new Map();
    stores.set(collection, store);
    if (
      access === "public" &&
      ![
        "public_promotions",
        "newsletter_publications",
        "directus_files",
      ].includes(collection)
    )
      throw Error("private data denied");
    if (method === "GET") {
      let rows = [...store.values()];
      const exact = u.searchParams.get("filter[id][_eq]"),
        kind = u.searchParams.get("filter[kind][_eq]");
      if (exact) rows = rows.filter((r) => r.id === exact);
      if (kind) rows = rows.filter((r) => r.kind === kind);
      return { data: structuredClone(id ? store.get(id) : rows) };
    }
    if (method === "DELETE") {
      store.delete(id);
      return {};
    }
    if (method === "POST") {
      if (store.has(body.id)) throw Error("duplicate");
      store.set(body.id, structuredClone(body));
      return { data: structuredClone(body) };
    }
    if (method === "PATCH") {
      const row = { ...store.get(id), ...structuredClone(body) };
      store.set(id, row);
      return { data: structuredClone(row) };
    }
    throw Error("unexpected");
  };
  return { cms, stores };
}
const offer = () => ({
  title: "Corte y estilo",
  locale: "es",
  kind: "promotion",
  summary: "Un nuevo look",
  html: "<p>Tu <strong>estilo</strong></p>",
  image: "",
  starts_on: "2026-12-01",
  ends_on: "2026-12-31",
  price: 800,
  original_price: 1000,
  terms: "Con reserva",
  coupon: "JLD",
  cta_url: "https://wa.me/525591856623",
  cta_label: "Reservar",
  featured: true,
});
test("scheduled offers use Mexico dates and reject unsafe or inconsistent content", () => {
  const p = validatePromotion(offer());
  assert(activePromotion(p, new Date("2027-01-01T04:00:00Z")));
  assert(!activePromotion(p, new Date("2027-01-01T07:00:00Z")));
  assert.throws(
    () => validatePromotion({ ...offer(), price: 2000 }),
    /precio/i,
  );
  assert.throws(
    () => validatePromotion({ ...offer(), starts_on: "2027-01-01" }),
    /fecha/i,
  );
  assert.equal(
    richHtml(
      '<p onclick=x>Hola<script>alert(1)</script><img src=x onerror=x><a href="javascript:alert(1)">enlace</a></p>',
    ),
    "<p>Hola<a>enlace</a></p>",
  );
});
test("drafts stay private, publication is a snapshot and stale saves cannot overwrite another editor", async () => {
  const { cms } = fixture(),
    m = createMarketing({
      cms,
      origin: "https://studio.test",
      secret: "x".repeat(48),
      now: () => new Date("2026-12-04T18:00:00Z"),
    });
  const p = await m.save("promotions", "owner", {
    revision: 0,
    payload: offer(),
  });
  assert.deepEqual(await m.publicPromotions("public", "es"), []);
  await m.publish("promotions", "owner", { id: p.id, revision: p.revision });
  assert.equal(
    (await m.publicPromotions("public", "es"))[0].title,
    "Corte y estilo",
  );
  await m.save("promotions", "owner", {
    id: p.id,
    revision: 1,
    payload: { ...offer(), title: "Borrador nuevo" },
  });
  assert.equal(
    (await m.publicPromotions("public", "es"))[0].title,
    "Corte y estilo",
  );
  await assert.rejects(
    m.save("promotions", "owner", { id: p.id, revision: 1, payload: offer() }),
    /otra sesión/i,
  );
  await m.unpublish("promotions", "owner", { id: p.id, revision: 2 });
  assert.deepEqual(await m.publicPromotions("public", "es"), []);
});
test("newsletter publication preserves selected offers and never exposes subscribers", async () => {
  const { cms } = fixture(),
    m = createMarketing({
      cms,
      origin: "https://studio.test",
      secret: "x".repeat(48),
    });
  const p = await m.save("promotions", "owner", {
    revision: 0,
    payload: offer(),
  });
  await m.publish("promotions", "owner", { id: p.id, revision: 1 });
  const n = await m.save("newsletters", "owner", {
    revision: 0,
    payload: {
      title: "Diciembre",
      month: "2026-12",
      locale: "es",
      subject: "Hola JLD",
      headline: "Nuevo estilo",
      html: "<p>Bienvenido</p>",
      promotion_ids: [p.id],
    },
  });
  await m.publish("newsletters", "owner", { id: n.id, revision: 1 });
  await m.save("promotions", "owner", {
    id: p.id,
    revision: 1,
    payload: { ...offer(), title: "Oferta nueva" },
  });
  await m.publish("promotions", "owner", { id: p.id, revision: 2 });
  const { html } = await m.newsletterHtml("public", n.id, true);
  assert.match(html, /Corte y estilo/);
  assert.doesNotMatch(html, /Oferta nueva/);
  await assert.rejects(m.subscribers("public"), /private data denied/);
});
test("consent is mandatory, subscriptions deduplicate, unsubscribe tokens are purpose-bound", async () => {
  const { cms } = fixture(),
    m = createMarketing({
      cms,
      origin: "https://studio.test",
      secret: "x".repeat(48),
    });
  await assert.rejects(
    m.subscribe("owner", { email: "test@example.test", consent: false }),
    /acepta/i,
  );
  await m.subscribe("owner", {
    email: "Test@example.test",
    name: "Test",
    consent: true,
  });
  await m.subscribe("owner", { email: "test@example.test", consent: true });
  const list = await m.subscribers("owner");
  assert.equal(list.length, 1);
  const token = m.unsubscribeToken(list[0].id);
  assert.equal(m.verifyUnsubscribe(token), list[0].id);
  assert.throws(
    () =>
      m.verifyUnsubscribe(
        token.slice(0, -1) + (token.endsWith("0") ? "1" : "0"),
      ),
    /válido/i,
  );
  assert(list[0].subscribed);
  await m.unsubscribe("owner", token);
  assert.equal((await m.subscribers("owner"))[0].subscribed, false);
});
test("sending requires confirmation, records each attempt before transport and blocks blind resend", async () => {
  const { cms, stores } = fixture();
  let calls = 0;
  const m = createMarketing({
    cms,
    origin: "https://studio.test",
    secret: "x".repeat(48),
    fetcher: async (url) => {
      assert(url.endsWith("/api/mail/send"));
      calls++;
      assert.equal(
        [...stores.get("newsletter_dispatch").values()][0].status,
        "pending",
      );
      throw Error("ambiguous timeout");
    },
  });
  const n = await m.save("newsletters", "owner", {
    revision: 0,
    payload: {
      title: "Diciembre",
      month: "2026-12",
      locale: "es",
      subject: "Hola",
      html: "<p>Hola</p>",
    },
  });
  await m.publish("newsletters", "owner", { id: n.id, revision: 1 });
  await m.subscribe("owner", { email: "test@example.test", consent: true });
  const id = (await m.subscribers("owner"))[0].id;
  const input = { id: n.id, revision: 1, subscriberIds: [id], confirm: true };
  await assert.rejects(m.send("owner", {}, input), /Conecta/i);
  await assert.rejects(
    m.send("owner", { mail: {} }, { ...input, confirm: false }),
    /confirma/i,
  );
  const result = await m.send(
    "owner",
    { mail: { cookie: "private", csrf: "private" } },
    input,
  );
  assert.equal(result.deliveries[0].status, "unknown");
  await m.send("owner", { mail: {} }, input);
  assert.equal(calls, 1);
});
test("JLD mind maps and editorial drafts persist separately and enforce graph integrity and revisions", async () => {
  const { cms } = fixture(),
    e = createEditorial({ cms }),
    s = { access: "owner" },
    root = randomUUID(),
    id = randomUUID();
  const map = {
    id,
    revision: 0,
    title: "JLD",
    root,
    nodes: [
      { id: root, x: 100, y: 100, title: "JLD", notes: "", color: "green" },
    ],
    edges: [],
    strokes: [],
  };
  assert.throws(() => validateEditorial("map", { ...map, root: randomUUID() }));
  const saved = await e.execute(s, "maps", "POST", map);
  assert.equal(saved.revision, 1);
  assert.equal((await e.execute(s, "maps", "GET")).maps.length, 1);
  await assert.rejects(e.execute(s, "maps", "POST", map), /otra sesión/i);
  const draft = {
    id: randomUUID(),
    title: "Newsletter",
    body: "Una idea para el equipo",
    author: "JLD",
    kind: "article",
  };
  await e.execute(s, "drafts/prepare", "POST", draft);
  const old = (await e.execute(s, "drafts", "GET")).drafts[0];
  await e.execute(s, "drafts", "POST", { ...old, body: "Revisado" });
  const prepared = await e.execute(s, "drafts/prepare", "POST", draft);
  assert.equal(prepared.body, "Revisado");
  assert.equal((await e.execute(s, "maps", "GET")).maps.length, 1);
});
test("unpublished newsletter changes cannot enter a previously approved delivery", async () => {
  const { cms } = fixture();
  let sent = 0;
  const m = createMarketing({
    cms,
    origin: "https://studio.test",
    secret: "x".repeat(48),
    fetcher: async () => {
      sent++;
      throw Error("must not send");
    },
  });
  const payload = {
    title: "Diciembre",
    month: "2026-12",
    locale: "es",
    subject: "Aprobado",
    html: "<p>Aprobado</p>",
  };
  const n = await m.save("newsletters", "owner", { revision: 0, payload });
  await m.publish("newsletters", "owner", { id: n.id, revision: 1 });
  await m.save("newsletters", "owner", {
    id: n.id,
    revision: 1,
    payload: { ...payload, subject: "No aprobado" },
  });
  await assert.rejects(
    m.send(
      "owner",
      { mail: {} },
      { id: n.id, revision: 1, subscriberIds: ["test"], confirm: true },
    ),
    /cambió/i,
  );
  assert.equal(sent, 0);
});
test("mailbox connection returns only a status and keeps opaque provider credentials out of the public response", async () => {
  const { cms } = fixture();
  const s = {};
  const m = createMarketing({
    cms,
    origin: "https://studio.test",
    secret: "x".repeat(48),
    fetcher: async (url) => {
      if (url.endsWith("/auth/login"))
        return new Response(
          JSON.stringify({
            csrfToken: "csrf-private",
            user: { email: "owner@example.test" },
          }),
          {
            status: 200,
            headers: [
              ["Content-Type", "application/json"],
              ["Set-Cookie", "olivia_session=opaque-private; HttpOnly"],
              ["Set-Cookie", "olivia_csrf=csrf-private"],
            ],
          },
        );
      if (url.endsWith("/api/me"))
        return Response.json({
          authenticated: true,
          user: { email: "owner@example.test" },
        });
      return Response.json({ ok: true });
    },
  });
  const result = await m.connect(s, {
    email: "owner@example.test",
    password: "never-persist-this",
    privacyAccepted: true,
  });
  assert.deepEqual(result, { connected: true, email: "owner@example.test" });
  assert(!JSON.stringify(s).includes("never-persist-this"));
  assert(!JSON.stringify(result).includes("opaque-private"));
  assert((await m.connection(s)).connected);
  await m.disconnect(s);
  assert(!s.mail);
});

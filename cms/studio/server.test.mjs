import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createStudioServer } from "./server.mjs";
import { editDocument } from "../content.mjs";
import { createMarketing } from "./marketing.mjs";

test("editor sessions enforce authentication, origin, safe fields and optimistic revisions; drafts stay separate", async () => {
  const id = "a".repeat(24),
    html =
      '<html><head><title>JLD</title><meta name="description" content="Salón"></head><body><p>Hola</p></body></html>';
  const entries = editDocument(html).entries,
    key = entries.find((e) => e.value === "Hola").key;
  let row = {
    id,
    path: "/",
    locale: "es",
    title: "JLD",
    published: {},
    draft: {},
    revision: 0,
  };
  const calls = [];
  const upstream = async (url, options) => {
    calls.push({
      url,
      method: options.method,
      authorization: options.headers.Authorization,
    });
    const body = options.body ? JSON.parse(options.body) : null;
    if (url.endsWith("/auth/login"))
      return Response.json({
        data: {
          access_token: "private-access",
          refresh_token: "private-refresh",
          expires: 3600000,
        },
      });
    if (url.includes("/users/me"))
      return Response.json({
        data: { id: "user", email: "owner@test", first_name: "Owner" },
      });
    if (url.includes("/items/site_pages?"))
      return Response.json({ data: [row] });
    if (url.endsWith("/items/site_pages/" + id)) {
      if (options.method === "PATCH") row = { ...row, ...body };
      return Response.json({ data: row });
    }
    if (url.endsWith("/auth/logout"))
      return new Response(null, { status: 204 });
    return Response.json({ error: "unexpected" }, { status: 404 });
  };
  const server = createStudioServer({
    cms: "https://cms.test",
    origin: "http://studio.test",
    secret: "x".repeat(48),
    secure: false,
    pages: [{ id, path: "/", html, entries }],
    fetch: upstream,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  let cookie = "";
  const request = (
    path,
    method = "GET",
    body,
    customOrigin = "http://studio.test",
  ) =>
    fetch(origin + path, {
      method,
      headers: {
        cookie,
        Origin: customOrigin,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  try {
    assert.equal((await request("/api/pages")).status, 401);
    assert.equal(
      (
        await request(
          "/api/login",
          "POST",
          { email: "owner@test", password: "test" },
          "https://evil.test",
        )
      ).status,
      403,
    );
    const login = await request("/api/login", "POST", {
      email: "owner@test",
      password: "test",
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie").split(";")[0];
    assert(!cookie.includes("private-access"));
    assert.match(login.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
    assert.equal((await request("/api/pages")).status, 200);
    assert.equal(
      (
        await request("/api/pages/" + id, "PATCH", {
          revision: 0,
          changes: { bad: "x" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request("/api/pages/" + id, "PATCH", {
          revision: 0,
          changes: { [key]: "Nuevo <script>alert(1)</script>texto" },
        })
      ).status,
      200,
    );
    assert.equal(row.draft[key], "Nuevo texto");
    assert.deepEqual(row.published, {});
    assert.equal(
      (
        await request("/api/pages/" + id, "PATCH", {
          revision: 0,
          changes: { [key]: "stale" },
        })
      ).status,
      409,
    );
    assert.equal(
      (await request("/api/pages/" + id + "/publish", "POST", { revision: 1 }))
        .status,
      200,
    );
    assert.deepEqual(row.draft, {});
    assert.equal(row.published[key], "Nuevo texto");
    assert.equal((await request("/api/rebuild", "POST", {})).status, 503);
    assert.equal((await request("/api/media", "POST", {})).status, 422);
    assert(
      !JSON.stringify(await (await request("/api/session")).json()).includes(
        "private-access",
      ),
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
test("public marketing exposes only approved offers and protects subscriptions and unsubscribe actions", async () => {
  const records = new Map(),
    calls = [];
  const secret = "z".repeat(48);
  const upstream = async (url, options) => {
    calls.push({
      url,
      method: options.method,
      authorization: options.headers.Authorization,
    });
    if (url.includes("/items/public_promotions"))
      return Response.json({ data: [] });
    if (url.includes("/items/newsletter_publications"))
      return Response.json({ data: [] });
    if (url.includes("/items/newsletter_subscribers")) {
      const value = options.body ? JSON.parse(options.body) : null;
      if (options.method === "POST") {
        records.set(value.id, value);
        return Response.json({ data: value });
      }
      if (options.method === "PATCH") {
        const id = new URL(url).pathname.split("/").pop();
        const row = { ...records.get(id), ...value };
        records.set(id, row);
        return Response.json({ data: row });
      }
      return Response.json({ data: [...records.values()] });
    }
    return Response.json({ error: "unexpected" }, { status: 404 });
  };
  const server = createStudioServer({
    cms: "https://cms.test",
    origin: "https://studio.test",
    secret,
    newsletterSecret: secret,
    publicReadToken: "public-reader",
    captureToken: "capture-only",
    secure: false,
    pages: [],
    fetch: upstream,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  try {
    const offers = await fetch(origin + "/public/promotions?locale=es", {
      headers: { Origin: "https://www.jeanlouisdavid.com.mx" },
    });
    assert.equal(offers.status, 200);
    assert.equal(
      offers.headers.get("access-control-allow-origin"),
      "https://www.jeanlouisdavid.com.mx",
    );
    assert.deepEqual(await offers.json(), { promotions: [] });
    assert(calls.some((c) => c.authorization === "Bearer public-reader"));
    assert.equal((await fetch(origin + "/api/subscribers")).status, 401);
    const subscribe = (from, consent) =>
      fetch(origin + "/public/newsletter/subscribe", {
        method: "POST",
        headers: { Origin: from, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.test", consent, name: "QA" }),
      });
    assert.equal((await subscribe("https://evil.test", true)).status, 403);
    assert.equal(
      (await subscribe("https://www.jeanlouisdavid.com.mx", false)).status,
      422,
    );
    assert.equal(records.size, 0);
    assert.equal(
      (await subscribe("https://www.jeanlouisdavid.com.mx", true)).status,
      200,
    );
    assert.equal(records.size, 1);
    const row = [...records.values()][0];
    assert(row.subscribed);
    assert.equal(row.source, "website");
    assert(
      calls.some(
        (c) => c.method === "POST" && c.authorization === "Bearer capture-only",
      ),
    );
    const m = createMarketing({
      cms: () => {},
      origin: "https://studio.test",
      secret,
    });
    const token = m.unsubscribeToken(row.id);
    assert.equal((await fetch(origin + "/unsubscribe/" + token)).status, 200);
    assert(records.get(row.id).subscribed);
    const optout = await fetch(origin + "/unsubscribe/" + token, {
      method: "POST",
      headers: {
        Origin: "https://studio.test",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "confirm=yes",
    });
    assert.equal(optout.status, 200);
    assert.equal(records.get(row.id).subscribed, false);
    const privateImage = await fetch(
      origin + "/public/media/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
    );
    assert.equal(privateImage.status, 404);
    assert(!calls.some((c) => c.url.includes("/assets/")));
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

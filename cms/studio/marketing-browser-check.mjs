// Firefox integration with private, reversible JLD fixtures. Never sends a real email.
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
const { firefox } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.STUDIO_TEST_URL || "http://127.0.0.1:4387";
const site = process.env.SITE_TEST_URL || "http://127.0.0.1:4329";
const cms = "https://directus-dev-9845f670.up.railway.app";
const creds = JSON.parse(
  await readFile(
    join(homedir(), ".local/share/jld-studio/access.json"),
    "utf8",
  ),
);
const nonce = Date.now().toString(36),
  label = "JLD QA " + nonce,
  email = "jld-qa+" + nonce + "@example.test";
const records = [];
const shots = join(tmpdir(), "jld-marketing-qa");
await mkdir(shots, { recursive: true });
const browser = await firefox.launch({ headless: true });
let subscriberId;
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("https://one.o7digitalgroup.com/**", (r) => r.abort());
  await p.goto(base);
  await p.locator("#login [name=email]").fill(creds.email);
  await p.locator("#login [name=password]").fill(creds.password);
  await p.locator("#login button").click();
  await p.locator("#workspace").waitFor({ state: "visible", timeout: 30000 });
  await p.locator("[data-view=promotions]").click();
  await p.locator("#offer-new").click();
  await p.locator("#offer-form [name=title]").fill(label);
  await p
    .locator("#offer-form [name=summary]")
    .fill("Borrador de control privado");
  await p.locator("#offer-form [name=price]").fill("800");
  await p.locator("#offer-form [name=original_price]").fill("1000");
  await p
    .locator("#offer-form [data-rich]")
    .fill("Oferta preparada para revisar.");
  let saved = p.waitForResponse(
    (r) =>
      r.url().endsWith("/api/promotions") && r.request().method() === "POST",
  );
  await p
    .getByRole("button", { name: "Guardar promoción", exact: true })
    .click();
  let response = await saved;
  assert.equal(response.status(), 200);
  let offer = await response.json();
  records.push(["studio_promotions", offer.id]);
  await p
    .locator("#offer-status")
    .filter({ hasText: "Borrador privado" })
    .waitFor();
  await p.screenshot({ path: join(shots, "promotions.png"), fullPage: true });
  await p.reload();
  await p.locator("#workspace").waitFor({ state: "visible" });
  await p.locator("[data-view=promotions]").click();
  await p.locator("#offers-list").getByText(label, { exact: true }).click();
  assert.equal(await p.locator("#offer-form [name=price]").inputValue(), "800");
  await p.locator("[data-view=newsletters]").click();
  await p.locator("#campaign-new").click();
  await p.locator("#campaign-form [name=title]").fill(label + " newsletter");
  await p.locator("#campaign-form [name=subject]").fill("Novedades JLD");
  await p.locator("#campaign-form [name=headline]").fill("Tu próximo estilo");
  await p
    .locator("#campaign-form [data-rich]")
    .fill("Contenido privado de la newsletter.");
  saved = p.waitForResponse(
    (r) =>
      r.url().endsWith("/api/newsletters") && r.request().method() === "POST",
  );
  await p
    .getByRole("button", { name: "Guardar newsletter", exact: true })
    .click();
  response = await saved;
  assert.equal(response.status(), 200);
  const campaign = await response.json();
  records.push(["studio_newsletters", campaign.id]);
  await p
    .frameLocator("#newsletter-preview")
    .getByRole("heading", { name: "Tu próximo estilo" })
    .waitFor();
  await p.screenshot({ path: join(shots, "newsletter.png"), fullPage: true });
  await p.locator("[data-view=mindmap]").click();
  await p.getByLabel("Tema", { exact: true }).fill(label + " mapa");
  await p
    .getByRole("button", { name: "+ Añadir subtema", exact: true })
    .click();
  await p
    .getByLabel("Tema", { exact: true })
    .fill("Ideas de newsletter " + nonce);
  await p
    .getByLabel("Notas y enfoque")
    .fill("Preparar temas del salón con el equipo.");
  saved = p.waitForResponse(
    (r) =>
      r.url().endsWith("/api/editorial/maps") &&
      r.request().method() === "POST",
  );
  await p.getByRole("button", { name: "Guardar mapa", exact: true }).click();
  response = await saved;
  assert.equal(response.status(), 200);
  const map = await response.json();
  records.push(["studio_editorial", map.id]);
  await p.getByText("Mapa guardado para el equipo.", { exact: true }).waitFor();
  await p.screenshot({ path: join(shots, "mindmap.png"), fullPage: true });
  await p
    .getByRole("button", {
      name: "Idea: Ideas de newsletter " + nonce,
      exact: true,
    })
    .click();
  saved = p.waitForResponse((r) =>
    r.url().endsWith("/api/editorial/drafts/prepare"),
  );
  await p
    .getByRole("button", { name: "Crear borrador de contenido", exact: true })
    .click();
  response = await saved;
  assert.equal(response.status(), 200);
  const draft = await response.json();
  records.push(["studio_editorial", draft.id]);
  await p.getByLabel("Contenido del borrador", { exact: true }).waitFor();
  assert(
    (
      await p.getByLabel("Contenido del borrador", { exact: true }).inputValue()
    ).includes("Preparar temas"),
  );
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({ path: join(shots, "mobile.png"), fullPage: true });
  const front = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  front.on("pageerror", (e) => errors.push(e.message));
  await front.route(
    "https://studio-dev-fda3d7e9.up.railway.app/public/**",
    async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === "/public/promotions") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "Access-Control-Allow-Origin": site },
          body: JSON.stringify({
            promotions: [
              {
                id: offer.id,
                title: "Una nueva experiencia",
                summary: "Promoción de muestra en una prueba aislada",
                price: 800,
                original_price: 1000,
                featured: true,
                image: "",
                terms: "Con reserva",
                coupon: "",
                starts_on: "",
                ends_on: "",
                html: "",
                cta_label: "Reservar",
                cta_url: "https://wa.me/525591856623",
              },
            ],
          }),
        });
      }
      const result = await route.fetch({
        url: base + u.pathname + u.search,
        headers: { ...route.request().headers(), origin: site },
      });
      return route.fulfill({ response: result });
    },
  );
  await front.goto(site + "/promociones/");
  await front
    .getByRole("heading", { name: "Una nueva experiencia", exact: true })
    .waitFor();
  const form = front.locator("[data-jld-newsletter]");
  await form.locator("[name=name]").fill(label);
  await form.locator("[name=email]").fill(email);
  await form.locator("[name=consent]").check();
  await form.locator("button").click();
  await form
    .locator("[data-newsletter-status]")
    .filter({ hasText: "Tu suscripción quedó registrada" })
    .waitFor();
  await front.screenshot({
    path: join(shots, "public-offers.png"),
    fullPage: true,
  });
  const subscribers = await (
    await p.request.get(base + "/api/subscribers")
  ).json();
  subscriberId = subscribers.find((s) => s.email === email)?.id;
  assert(subscriberId);
  records.push(["newsletter_subscribers", subscriberId]);
  assert.equal(
    subscribers.find((s) => s.id === subscriberId).source,
    "website",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Firefox: promotion and newsletter drafts persist, rich preview works, JLD mind map and linked draft persist, mobile fits, public offer rendering and consent capture pass. No public promotion or real email created.",
  );
} finally {
  const login = await fetch(cms + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: creds.email, password: creds.password }),
  });
  assert(login.ok);
  const auth = (await login.json()).data;
  for (const [collection, id] of records.reverse()) {
    const r = await fetch(cms + "/items/" + collection + "/" + id, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + auth.access_token },
    });
    assert(r.ok, "Remove the exact QA fixture " + collection);
  }
  await fetch(cms + "/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: auth.refresh_token }),
  });
  await browser.close();
}

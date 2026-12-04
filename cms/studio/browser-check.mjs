// Live Firefox check against JLD dev. Restores private draft fixtures in finally.
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
const { firefox } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = "https://studio-dev-fda3d7e9.up.railway.app";
const cms = "https://directus-dev-9845f670.up.railway.app";
const credentials = JSON.parse(
  await readFile(
    join(homedir(), ".local/share/jld-studio/access.json"),
    "utf8",
  ),
);
const login = await fetch(cms + "/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: credentials.email,
    password: credentials.password,
  }),
});
assert(login.ok, "JLD dev credentials required.");
const auth = (await login.json()).data;
const headers = {
  Authorization: `Bearer ${auth.access_token}`,
  "Content-Type": "application/json",
};
const browser = await firefox.launch({ headless: true });
const shots = join(tmpdir(), "jld-studio-qa");
await mkdir(shots, { recursive: true });
let original, ownedRevision, uploaded;
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base);
  await page.locator("#login [name=email]").fill(credentials.email);
  await page.locator("#login [name=password]").fill(credentials.password);
  await page.locator("#login button").click();
  await page.locator(".page-card").first().waitFor({ timeout: 30000 });
  for (const locale of ["en", "fr", "es"]) {
    await page.locator("#locale").selectOption(locale);
    assert.equal(await page.locator(".page-card").count(), 12);
  }
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".page-card img")].every(
        (img) => img.complete && img.naturalWidth > 0,
      ),
    { timeout: 60000 },
  );
  await page.screenshot({ path: join(shots, "pages.png"), fullPage: true });
  const pages = await (await page.request.get(base + "/api/pages")).json();
  const row = pages.find((p) => p.path === "/nosotros/");
  original = await (
    await page.request.get(base + "/api/pages/" + row.id)
  ).json();
  assert.deepEqual(
    original.draft,
    {},
    "Refuse to replace an existing user's draft.",
  );
  ownedRevision = original.revision;
  await page.getByRole("button", { name: /Nosotros.*nosotros/ }).click();
  const frame = page.frameLocator("#preview");
  await frame.locator("[data-jld-edit]").first().waitFor();
  const text = original.entries.find(
    (e) => e.kind === "text" && e.value.includes("Desde 1961"),
  );
  assert(text);
  const probe =
    "Desde 1961, Jean Louis David — comprobación privada del Studio.";
  await frame.locator(`[data-jld-edit="${text.key}"]`).fill(probe);
  await page.waitForTimeout(100);
  async function save() {
    const saved = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/pages/" + row.id) &&
        r.request().method() === "PATCH",
    );
    await page.locator("#save").click();
    const response = await saved;
    assert.equal(response.status(), 200);
    ownedRevision = (await response.json()).revision;
    await page.waitForFunction(() => !document.getElementById("save").disabled);
  }
  await save();
  let state = await (
    await page.request.get(base + "/api/pages/" + row.id)
  ).json();
  assert.equal(state.draft[text.key], probe);
  assert.deepEqual(state.published, original.published);
  await frame
    .locator(`[data-jld-edit="${text.key}"]`)
    .filter({ hasText: probe })
    .waitFor();
  const image = original.entries.find((e) => e.kind === "background");
  await frame.locator(`[data-jld-edit-background="${image.key}"]`).click();
  await page.locator("#choose-image").click();
  await page.locator("#media-picker .media-card").first().click();
  await save();
  state = await (await page.request.get(base + "/api/pages/" + row.id)).json();
  assert.match(state.draft[image.key], /^directus:\/\//);
  await page.locator("#tab-seo").click();
  await page.locator("#seo-title").fill("Jean Louis David · revisión privada");
  await page.locator("#apply-seo").click();
  await save();
  state = await (await page.request.get(base + "/api/pages/" + row.id)).json();
  assert.equal(state.draft["@title"], "Jean Louis David · revisión privada");
  assert.deepEqual(state.published, original.published);
  const ready = await page.request.get(
    base + "/media/" + state.draft[image.key].slice(11),
  );
  assert.equal(ready.status(), 200);
  await page.screenshot({ path: join(shots, "editor.png"), fullPage: true });
  page.once("dialog", (dialog) => dialog.accept());
  const discarded = page.waitForResponse((r) => r.url().endsWith("/discard"));
  await page.locator("#discard").click();
  const discardedResponse = await discarded;
  assert.equal(discardedResponse.status(), 200);
  ownedRevision = (await discardedResponse.json()).revision;
  await page.waitForFunction(
    () => !document.getElementById("discard").disabled,
  );
  state = await (await page.request.get(base + "/api/pages/" + row.id)).json();
  assert.deepEqual(state.draft, original.draft);
  assert.deepEqual(state.published, original.published);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({ path: join(shots, "mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('[data-view="media"]').click();
  const uploadResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/media") && r.request().method() === "POST",
  );
  await page
    .locator("#upload")
    .setInputFiles("public/wp-content/uploads/2024/09/nosotros-1.webp");
  const uploadResult = await uploadResponse;
  assert.equal(uploadResult.status(), 201);
  uploaded = (await uploadResult.json()).id;
  assert.equal(
    (await page.request.get(base + "/media/" + uploaded)).status(),
    200,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Firefox: three languages, inline text, private draft persistence, image replacement, SEO, discard, mobile and image upload passed.",
  );
} finally {
  if (uploaded) {
    const result = await fetch(cms + "/files/" + uploaded, {
      method: "DELETE",
      headers,
    });
    assert(result.ok, "Remove the upload QA fixture.");
  }
  if (original) {
    const current = (
      await (
        await fetch(cms + "/items/site_pages/" + original.id, { headers })
      ).json()
    ).data;
    if (JSON.stringify(current.draft) !== JSON.stringify(original.draft)) {
      assert.equal(
        current.revision,
        ownedRevision,
        "Another editor changed this page; refuse to overwrite their work.",
      );
      const restored = await fetch(cms + "/items/site_pages/" + original.id, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          draft: original.draft,
          revision: current.revision + 1,
        }),
      });
      assert(restored.ok, "Restore the private QA draft.");
    }
  }
  await browser.close();
  await fetch(cms + "/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: auth.refresh_token }),
  });
}

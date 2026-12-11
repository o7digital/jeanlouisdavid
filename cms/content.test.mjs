import test from "node:test";
import assert from "node:assert/strict";
import {
  editDocument,
  previewDocument,
  cleanRichText,
  safeUrl,
} from "./content.mjs";

const html =
  '<!doctype html><html><head><title>Mi salón</title><meta name="description" content="Belleza"><style>body{color:red}</style><script>window.secret="test"</script></head><body><h1>Hola &amp; estilo</h1><p>Un <strong>gran</strong> salón.</p><img src="data:image/svg+xml;base64,abc" data-src="/photo.webp" data-srcset="/photo-small.webp 300w" alt="Cabello"><a href="/contacto/" onclick="alert(1)">Reserva</a><form action="/book"><input placeholder="Tu nombre"></form></body></html>';
test("adding a marketing module preserves the identities of existing editable content", () => {
  const original = editDocument(html).entries;
  const updated = editDocument(
    html.replace(
      "<h1>",
      '<section data-jld-managed="marketing"><p>Hola &amp; estilo</p></section><h1>',
    ),
  ).entries;
  assert.deepEqual(updated, original);
});
test("indexes lazy images, links, input placeholders and stable text without indexing scripts or styles", () => {
  const first = editDocument(html).entries,
    second = editDocument(html).entries;
  assert.deepEqual(first, second);
  assert(first.some((e) => e.kind === "image" && e.value === "/photo.webp"));
  assert(first.some((e) => e.kind === "attribute" && e.value === "Tu nombre"));
  assert(
    !first.some(
      (e) => e.value.includes("window.secret") || e.value.includes("color:red"),
    ),
  );
});
test("applies rich text and both SEO tags; rejects stale keys", () => {
  const field = editDocument(html).entries.find(
    (e) => e.value === "Hola & estilo",
  );
  const result = editDocument(html, {
    [field.key]: "Hola <strong>mundo</strong>",
    "@title": "Nuevo título",
    "@description": "Nueva descripción",
  }).html;
  assert.match(result, /<h1>Hola <strong>mundo<\/strong><\/h1>/);
  assert.match(result, /<title>Nuevo título<\/title>/);
  assert.match(result, /content="Nueva descripción"/);
  assert.throws(() => editDocument(html, { unknown: "oops" }), /no coincide/);
  const schema = editDocument(
    html.replace(
      "</head>",
      '<script type="application/ld+json">{"name":"Mi salón","description":"Belleza"}</script></head>',
    ),
    { "@title": "Nuevo", "@description": "Detalle" },
  ).html;
  assert.match(schema, /"name":"Nuevo","description":"Detalle"/);
});
test("neutralizes active HTML and encoded unsafe links while preserving safe formatting", () => {
  const value = cleanRichText(
    '<strong onclick="alert(1)">Hola</strong><script>alert(1)</script><img src=x onerror=alert(1)><a href="jav&#x61;script:alert(1)">x</a><em>sí</em>',
  );
  assert.equal(value, "<strong>Hola</strong><a>x</a><em>sí</em>");
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,test",
    "https://ok.test/\n",
    "//evil.test",
    "/\\evil.test",
  ])
    assert.equal(safeUrl(url), false, url);
});
test("image replacement removes old lazy and responsive sources", () => {
  const field = editDocument(html).entries.find((e) => e.kind === "image");
  const result = editDocument(
    html,
    { [field.key]: "directus://aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa" },
    { mediaUrl: () => "/_cms/test" },
  ).html;
  assert.match(result, /src="\/_cms\/test"/);
  assert.doesNotMatch(result, /data-src|srcset/);
});
test("preview removes site scripts and handlers, resolves editor assets to Studio and loads lazy images", () => {
  const result = previewDocument(
    html,
    {},
    "https://www.jeanlouisdavid.com.mx/",
    (v) => v,
    "https://studio.test",
  );
  assert.doesNotMatch(result, /window.secret|onclick=|action="\/book"/);
  assert.match(result, /body\{color:red\}/);
  assert.match(result, /src="https:\/\/studio.test\/editor-frame.js"/);
  assert.match(result, /src="\/photo.webp"/);
  assert.match(result, /data-jld-edit=/);
});
test("a blue YouTube field updates the real embed and stays inert in preview", () => {
  const html = `<div class="avia-video" data-original_url="https://youtu.be/wXGAm8w4mh8"><script type="text/html" class="av-video-tmpl"><iframe src="about:blank" data-litespeed-src="https://www.youtube.com/embed/wXGAm8w4mh8?mute=1"></iframe></script></div>`;
  const { entries } = editDocument(html);
  const video = entries.find((entry) => entry.kind === "video");
  assert(video);
  const changes = { [video.key]: "https://www.youtube.com/watch?v=jNQXAC9IVRw" };
  const published = editDocument(html, changes).html;
  assert.match(published, /data-original_url="https:\/\/youtu\.be\/jNQXAC9IVRw"/);
  assert.match(published, /youtube\.com\/embed\/jNQXAC9IVRw\?mute=1/);
  assert.doesNotMatch(published, /wXGAm8w4mh8/);
  const preview = previewDocument(html, changes, "https://site.test", (url) => url, "https://studio.test");
  assert.match(preview, /class="jld-video-preview"/);
  assert.doesNotMatch(preview, /<iframe|av-video-tmpl/);
  assert.throws(() => editDocument(html, { [video.key]: "https://youtube.com.attacker.test/watch?v=jNQXAC9IVRw" }), /YouTube/);
});

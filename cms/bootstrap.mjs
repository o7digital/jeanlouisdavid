// Run with the JLD Directus dev service environment. Additive and repeatable.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, extname } from "node:path";

const base = process.env.PUBLIC_URL;
if (
  base !== "https://directus-dev-9845f670.up.railway.app" ||
  !process.env.ADMIN_TOKEN
)
  throw new Error("Use JLD Directus dev variables.");
const api = async (path, method = "GET", body) => {
  const form = body instanceof FormData;
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.ADMIN_TOKEN}`,
      ...(body && !form ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      `${method} ${path}: ${response.status} ${JSON.stringify(result.errors)}`,
    );
  return result.data;
};
function field(name, type = "string", options = {}) {
  return {
    field: name,
    type,
    schema: {
      is_nullable: true,
      ...(type === "string" ? { max_length: 2000 } : {}),
      ...options.schema,
    },
    meta: {
      interface:
        type === "json"
          ? "input-code"
          : type === "text"
            ? "input-multiline"
            : "input",
      width: "full",
      ...options.meta,
    },
  };
}
const definitions = {
  pages: {
    icon: "web",
    label: "Páginas importadas de DatoCMS",
    fields: [
      "title",
      "slug",
      "route",
      "seoTitle",
      "seoDescription",
      "heroTitle",
      "locale",
    ].map((n) => field(n)),
  },
  services: {
    icon: "content_cut",
    label: "Servicios importados",
    fields: [
      field("title"),
      field("slug"),
      field("shortDescription", "json"),
      field("order", "integer"),
      field("locale"),
    ],
  },
  salons: {
    icon: "storefront",
    label: "Salones importados",
    fields: ["name", "slug", "address", "phone", "googleMapUrl"]
      .map((n) => field(n))
      .concat(field("order", "integer")),
  },
  site_pages: {
    icon: "edit_note",
    label: "Studio · páginas y borradores",
    fields: [
      field("path"),
      field("locale"),
      field("title"),
      field("published", "json", {
        schema: { default_value: {} },
        meta: { note: "Contenido usado por el build de la vista previa." },
      }),
      field("draft", "json", {
        schema: { default_value: {} },
        meta: { note: "Borrador privado, editado desde JLD Studio." },
      }),
      field("revision", "integer", { schema: { default_value: 0 } }),
    ],
  },
  migration_archive: {
    icon: "inventory_2",
    label: "Archivo de migración",
    fields: [field("source"), field("exported_at"), field("payload", "json")],
  },
};
const collections = await api("/collections");
for (const [name, definition] of Object.entries(definitions)) {
  if (collections.some((c) => c.collection === name)) continue;
  await api("/collections", "POST", {
    collection: name,
    schema: {},
    meta: {
      icon: definition.icon,
      translations: [{ language: "es-ES", translation: definition.label }],
      display_template:
        name === "site_pages" ? "{{locale}} · {{title}}" : "{{title}}",
    },
    fields: [
      field("id", "string", {
        schema: { is_primary_key: true, is_nullable: false, max_length: 200 },
        meta: { hidden: true },
      }),
      ...definition.fields,
    ],
  });
  console.log("Created collection:", name);
}
async function insertMissing(collection, rows) {
  const existing = new Set(
    (await api(`/items/${collection}?limit=-1&fields=id`)).map((r) => r.id),
  );
  const fresh = rows.filter((r) => !existing.has(r.id));
  for (let i = 0; i < fresh.length; i += 20)
    await api(`/items/${collection}`, "POST", fresh.slice(i, i + 20));
  console.log(collection, `${fresh.length} added; ${existing.size} retained`);
}
const archive = JSON.parse(await readFile("cms/.migration/dato.json", "utf8"));
await insertMissing("pages", archive.data.allPages);
await insertMissing("services", archive.data.allServices);
await insertMissing("salons", archive.data.allSalons);
await insertMissing("migration_archive", [
  {
    id: "datocms-published",
    source: "DatoCMS delivery API",
    exported_at: archive.exportedAt,
    payload: archive.data,
  },
]);
const snapshots = JSON.parse(
  await readFile("cms/.snapshot/pages.json", "utf8"),
);
await insertMissing(
  "site_pages",
  snapshots.map((p) => ({
    id: p.id,
    path: p.path,
    locale: p.locale,
    title: p.title,
    published: {},
    draft: {},
    revision: 0,
  })),
);

const policies = await api("/policies?limit=-1");
let policy = policies.find((p) => p.name === "Website build");
if (!policy)
  policy = await api("/policies", "POST", {
    name: "Website build",
    icon: "public",
    admin_access: false,
    app_access: false,
  });
const permissions = await api("/permissions?limit=-1");
for (const collection of [
  "pages",
  "services",
  "salons",
  "site_pages",
  "directus_files",
])
  if (
    !permissions.some(
      (p) =>
        p.policy === policy.id &&
        p.collection === collection &&
        p.action === "read",
    )
  ) {
    await api("/permissions", "POST", {
      policy: policy.id,
      collection,
      action: "read",
      permissions: {},
      fields: ["*"],
    });
  }
const roles = await api("/roles?limit=-1");
let role = roles.find((r) => r.name === "Website build");
if (!role)
  role = await api("/roles", "POST", {
    name: "Website build",
    icon: "public",
    policies: [{ policy: policy.id }],
  });
const users = await api(
  "/users?filter[first_name][_eq]=Website%20build&limit=-1",
);
if (!users.length)
  await api("/users", "POST", {
    first_name: "Website build",
    role: role.id,
    status: "active",
    token: process.env.WEBSITE_READ_TOKEN,
  });

// Copy all original page imagery to the private Directus media library.
const sources = [
  ...new Set(
    snapshots.flatMap((p) =>
      p.entries
        .filter((e) => ["image", "background"].includes(e.kind))
        .map((e) => e.value),
    ),
  ),
];
const files = await api("/files?limit=-1&fields=id");
const uploaded = new Set(files.map((f) => f.id));
let count = 0;
for (const src of sources) {
  if (!src.startsWith("/") || src.startsWith("//")) continue;
  const path = resolve("public", "." + decodeURIComponent(src).split("?")[0]);
  if (!path.startsWith(resolve("public") + "/"))
    throw new Error("Invalid source media path.");
  const type = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
  }[extname(path).toLowerCase()];
  if (!type) continue;
  const hex = createHash("sha256")
    .update("jld-media:" + src)
    .digest("hex");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  if (uploaded.has(id)) continue;
  let bytes;
  try {
    bytes = await readFile(path);
  } catch {
    console.log("Source media unavailable:", src);
    continue;
  }
  const form = new FormData();
  form.set("id", id);
  form.set("title", path.split("/").pop());
  form.set("file", new Blob([bytes], { type }), path.split("/").pop());
  await api("/files", "POST", form);
  count++;
}
await api("/settings", "PATCH", {
  project_name: "Jean Louis David · Studio",
  project_color: "#006D51",
  default_language: "es-ES",
});
const accessDirectory = resolve(process.env.HOME, ".local/share/jld-studio");
await mkdir(accessDirectory, { recursive: true, mode: 0o700 });
await writeFile(
  resolve(accessDirectory, "access.json"),
  JSON.stringify(
    {
      directus: base + "/admin",
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log(
  `Migration complete. ${snapshots.length} localized pages; ${count} images imported. Owner access saved outside the repository.`,
);

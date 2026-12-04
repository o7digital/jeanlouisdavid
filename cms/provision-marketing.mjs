import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import deployment from "./deployment.json" with { type: "json" };
if (
  process.env.PUBLIC_URL !== deployment.directusUrl ||
  !process.env.ADMIN_TOKEN
)
  throw new Error("Use JLD Directus dev variables.");
const api = async (path, method = "GET", body) => {
  const r = await fetch(deployment.directusUrl + path, {
    method,
    headers: {
      Authorization: "Bearer " + process.env.ADMIN_TOKEN,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60000),
  });
  const p = r.status === 204 ? {} : await r.json();
  if (!r.ok)
    throw new Error(
      `${method} ${path}: ${r.status} ${JSON.stringify(p.errors)}`,
    );
  return p.data;
};
const field = (name, type = "string") => ({
  field: name,
  type,
  schema: {
    is_nullable: true,
    ...(type === "string" ? { max_length: 2000 } : {}),
  },
  meta: { interface: type === "json" ? "input-code" : "input" },
});
const definitions = {
  studio_promotions: [
    "Promociones · borradores",
    "local_offer",
    [
      field("title"),
      field("locale"),
      field("revision", "integer"),
      field("payload", "json"),
      field("updated_at"),
    ],
  ],
  public_promotions: [
    "Promociones · publicadas",
    "campaign",
    [
      field("title"),
      field("locale"),
      field("revision", "integer"),
      field("payload", "json"),
      field("published_at"),
    ],
  ],
  studio_newsletters: [
    "Newsletter · borradores",
    "mail",
    [
      field("title"),
      field("locale"),
      field("revision", "integer"),
      field("payload", "json"),
      field("updated_at"),
    ],
  ],
  newsletter_publications: [
    "Newsletter · publicaciones",
    "mark_email_read",
    [
      field("title"),
      field("locale"),
      field("revision", "integer"),
      field("payload", "json"),
      field("published_at"),
    ],
  ],
  newsletter_subscribers: [
    "Newsletter · suscriptores",
    "contacts",
    [
      field("email"),
      field("name"),
      field("locale"),
      field("subscribed", "boolean"),
      field("consent_at"),
      field("consent_version"),
      field("source"),
      field("unsubscribed_at"),
    ],
  ],
  newsletter_dispatch: [
    "Newsletter · historial de envío",
    "outgoing_mail",
    [
      field("campaign_id"),
      field("subscriber_id"),
      field("revision", "integer"),
      field("status"),
      field("attempted_at"),
    ],
  ],
  studio_editorial: [
    "Mapas mentales · documentos privados",
    "hub",
    [
      field("kind"),
      field("data", "json"),
      field("revision", "integer"),
      field("updated_at"),
    ],
  ],
};
const existing = await api("/collections");
for (const [name, [label, icon, fields]] of Object.entries(definitions))
  if (!existing.some((c) => c.collection === name)) {
    await api("/collections", "POST", {
      collection: name,
      schema: {},
      meta: { icon, translations: [{ language: "es-ES", translation: label }] },
      fields: [
        {
          field: "id",
          type: "string",
          schema: { is_primary_key: true, is_nullable: false, max_length: 100 },
          meta: { hidden: true },
        },
        ...fields,
      ],
    });
    console.log("Created", name);
  }
const policies = await api("/policies?limit=-1"),
  permissions = await api("/permissions?limit=-1");
const website = policies.find((p) => p.name === "Website build");
if (!website) throw new Error("Website build policy missing.");
for (const collection of ["public_promotions", "newsletter_publications"])
  if (
    !permissions.some(
      (p) =>
        p.policy === website.id &&
        p.collection === collection &&
        p.action === "read",
    )
  )
    await api("/permissions", "POST", {
      policy: website.id,
      collection,
      action: "read",
      permissions: {},
      fields: ["*"],
    });
let capture = policies.find((p) => p.name === "JLD newsletter subscription");
if (!capture)
  capture = await api("/policies", "POST", {
    name: "JLD newsletter subscription",
    icon: "mail",
    app_access: false,
    admin_access: false,
  });
for (const action of ["read", "create", "update"])
  if (
    !permissions.some(
      (p) =>
        p.policy === capture.id &&
        p.collection === "newsletter_subscribers" &&
        p.action === action,
    )
  )
    await api("/permissions", "POST", {
      policy: capture.id,
      collection: "newsletter_subscribers",
      action,
      permissions: {},
      fields: ["*"],
    });
let role = (await api("/roles?limit=-1")).find(
  (r) => r.name === "JLD newsletter subscription",
);
if (!role)
  role = await api("/roles", "POST", {
    name: "JLD newsletter subscription",
    policies: [{ policy: capture.id }],
  });
const current = spawnSync(
  "railway",
  [
    "variable",
    "list",
    "--project",
    deployment.projectId,
    "--service",
    "studio",
    "--environment",
    "dev",
    "--json",
  ],
  { encoding: "utf8" },
);
if (current.status !== 0)
  throw new Error("Cannot inspect Studio configuration.");
const vars = JSON.parse(current.stdout);
const secret = vars.NEWSLETTER_SECRET || randomBytes(48).toString("base64url"),
  captureToken =
    vars.NEWSLETTER_CAPTURE_TOKEN || randomBytes(48).toString("base64url");
const users = await api(
  "/users?filter[first_name][_eq]=JLD%20newsletter%20subscription&limit=-1",
);
if (!users.length)
  await api("/users", "POST", {
    first_name: "JLD newsletter subscription",
    role: role.id,
    status: "active",
    token: captureToken,
  });
else if (!vars.NEWSLETTER_CAPTURE_TOKEN)
  throw new Error("Recover the existing capture token; do not overwrite it.");
for (const [name, value] of Object.entries({
  NEWSLETTER_SECRET: secret,
  NEWSLETTER_CAPTURE_TOKEN: captureToken,
  JLD_PUBLIC_READ_TOKEN: "${{directus.WEBSITE_READ_TOKEN}}",
})) {
  const r = spawnSync(
    "railway",
    [
      "variable",
      "set",
      name,
      "--stdin",
      "--project",
      deployment.projectId,
      "--service",
      "studio",
      "--environment",
      "dev",
      "--skip-deploys",
      "--json",
    ],
    { input: value, encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error("Could not configure " + name);
  console.log("Configured", name);
}
console.log(
  "Marketing and private editorial collections provisioned. No campaign, subscriber or email was created.",
);

const snapshot = JSON.parse(await readFile("cms/.snapshot/pages.json", "utf8"));
const pages = await api("/items/site_pages?limit=-1&fields=id");
let added = 0;
for (const p of snapshot)
  if (!pages.some((row) => row.id === p.id)) {
    await api("/items/site_pages", "POST", {
      id: p.id,
      path: p.path,
      locale: p.locale,
      title: p.title,
      published: {},
      draft: {},
      revision: 0,
    });
    added++;
  }
console.log("New editable pages registered:", added);

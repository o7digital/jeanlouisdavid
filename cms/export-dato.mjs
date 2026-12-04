// Optional, one-time export executed in the existing Vercel build environment.
// Only published delivery content is exported; credentials never leave Vercel.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

if (process.env.DATOCMS_EXPORT_DEST) {
  const token = process.env.DATOCMS_API_TOKEN;
  if (!token || token === "[SENSITIVE]")
    throw new Error("DatoCMS delivery token unavailable.");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (process.env.DATOCMS_ENVIRONMENT)
    headers["X-Environment"] = process.env.DATOCMS_ENVIRONMENT;
  const query = `{allPages(first:100){id title slug route seoTitle seoDescription heroTitle locale} allServices(first:100){id title slug shortDescription{value} order locale} allSalons(first:100,orderBy:order_ASC){id name slug address phone googleMapUrl order}}`;
  const response = await fetch("https://graphql.datocms.com/", {
    method: "POST",
    headers,
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(60000),
  });
  const payload = await response.json();
  if (!response.ok || payload.errors)
    throw new Error(
      `DatoCMS export failed (${response.status}): ${JSON.stringify(payload.errors || [])}`,
    );
  await mkdir(dirname(process.env.DATOCMS_EXPORT_DEST), { recursive: true });
  await writeFile(
    process.env.DATOCMS_EXPORT_DEST,
    JSON.stringify({
      exportedAt: new Date().toISOString(),
      data: payload.data,
    }),
  );
  console.log(
    "DatoCMS published export complete:",
    Object.fromEntries(
      Object.entries(payload.data).map(([k, v]) => [k, v.length]),
    ),
  );
}

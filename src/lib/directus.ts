const cache = new Map<string, Promise<unknown[]>>();
const env = (name: string): string | undefined =>
  import.meta.env[name] ?? process.env[name];

export async function readCmsCollection<T>(collection: string): Promise<T[]> {
  const base = env("DIRECTUS_URL")?.replace(/\/$/, "");
  if (!base) return [];
  const token = env("DIRECTUS_READ_TOKEN");
  if (!token || token === "[SENSITIVE]")
    throw new Error("Configure DIRECTUS_READ_TOKEN for the website build.");
  if (!/^[a-z_]+$/.test(collection)) throw new Error("Invalid collection.");
  if (!cache.has(collection))
    cache.set(
      collection,
      (async () => {
        const response = await fetch(
          `${base}/items/${collection}?limit=-1&sort=id`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(60000),
          },
        );
        if (!response.ok)
          throw new Error(
            `Directus ${collection}: HTTP ${response.status}. Build stopped to retain the previous deployment.`,
          );
        const payload = await response.json();
        if (!Array.isArray(payload.data) || payload.errors)
          throw new Error(`Invalid CMS collection: ${collection}.`);
        return payload.data;
      })(),
    );
  return (await cache.get(collection)) as T[];
}

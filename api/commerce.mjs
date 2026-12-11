const branchHost = 'jeanlouisdavid-git-dev2-olivier-steineur.vercel.app';
const routes = { catalog: ['GET', '/api/catalog'], order: ['POST', '/api/orders'], cancel: ['POST', '/api/orders/cancel'] };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, body) => res.status(status).json(body);
  if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== 'dev2') {
    return send(404, { error: 'Tienda no disponible.' });
  }
  const query = new URL(req.url, 'https://commerce.invalid').searchParams;
  const action = query.get('action');
  if (!Object.hasOwn(routes, action)) return send(404, { error: 'Ruta no disponible.' });
  const [method, path] = routes[action];
  if (req.method !== method) {
    res.setHeader('Allow', method);
    return send(405, { error: 'Método no disponible.' });
  }
  let body;
  if (method === 'POST') {
    const origins = [branchHost, process.env.VERCEL_URL].filter(Boolean).map((host) => `https://${host}`);
    if (!origins.includes(req.headers.origin)) return send(403, { error: 'Origen no autorizado.' });
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(415, { error: 'Se requiere JSON.' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return send(400, { error: 'JSON no válido.' });
    body = JSON.stringify(req.body);
    if (Buffer.byteLength(body) > 4096) return send(413, { error: 'Solicitud demasiado grande.' });
  }
  try {
    const origin = new URL(process.env.JLD_COMMERCE_ORIGIN);
    const key = process.env.JLD_COMMERCE_PROXY_KEY;
    if (origin.origin !== 'https://commerce-dev2.up.railway.app' || !key) throw new Error('Commerce preview unavailable');
    const endpoint = new URL(path, origin.origin);
    if (action === 'catalog') endpoint.searchParams.set('salon', query.get('salon') || '');
    const upstream = await fetch(endpoint, {
      method, body, headers: { 'x-jld-commerce-key': key, 'Content-Type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    return send(upstream.status, await upstream.json());
  } catch (error) {
    console.error('JLD commerce proxy request failed', error.name);
    return send(503, { error: 'La tienda de prueba no está disponible.' });
  }
}

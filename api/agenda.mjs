import { proxyCommerce } from './commerce.mjs';

export default function handler(req, res) {
  return proxyCommerce(req, res, () => req.method !== 'POST' ? 'agenda'
    : ['hold', 'release'].includes(req.body?.action) ? req.body.action : null);
}

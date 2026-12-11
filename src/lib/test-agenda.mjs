import { createHash, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";

export const salons = { "santa-fe": "Santa Fe", polanco: "Polanco" };
export const services = {
  corte: { name: "Corte", minutes: 45 },
  peinado: { name: "Peinado", minutes: 45 },
  barberia: { name: "Barbería", minutes: 30 },
  manicure: { name: "Manicure", minutes: 45 },
};

const hash = (value) => createHash("sha256").update(value).digest("hex");
export const validSelection = (salon, service) =>
  Object.hasOwn(salons, salon) && Object.hasOwn(services, service);

export function agendaDatabase(url = process.env.JLD_AGENDA_DATABASE_URL) {
  if (!url || !new URL(url).hostname.endsWith(".neon.tech")) {
    throw new Error("Configure the dedicated JLD agenda database.");
  }
  return neon(url);
}

export function agendaStore(sql) {
  return {
    list(salon, service) {
      return sql`SELECT id, starts_at, ends_at
        FROM jld_dev2_slots
        WHERE salon = ${salon} AND service = ${service} AND starts_at > now()
          AND (held_until IS NULL OR held_until <= now())
        ORDER BY starts_at LIMIT 40`;
    },
    async hold(id) {
      const token = randomBytes(24).toString("base64url");
      const [slot] = await sql`UPDATE jld_dev2_slots
        SET hold_token = ${hash(token)}, held_until = LEAST(starts_at, now() + interval '10 minutes')
        WHERE id = ${id} AND starts_at > now()
          AND (held_until IS NULL OR held_until <= now())
        RETURNING id, salon, service, starts_at, ends_at, held_until`;
      return slot ? { ...slot, token } : null;
    },
    async release(id, token) {
      const [slot] = await sql`UPDATE jld_dev2_slots
        SET held_until = NULL, hold_token = NULL
        WHERE id = ${id} AND hold_token = ${hash(token)}
        RETURNING id`;
      return Boolean(slot);
    },
  };
}

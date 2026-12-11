import { agendaDatabase } from "../src/lib/test-agenda.mjs";

if (process.argv[2] !== "--test-only") throw new Error("Use --test-only with the dedicated JLD preview database.");
const sql = agendaDatabase();
await sql`CREATE TABLE IF NOT EXISTS jld_dev2_slots (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  salon text NOT NULL CHECK (salon IN ('santa-fe', 'polanco')),
  service text NOT NULL CHECK (service IN ('corte', 'peinado', 'barberia', 'manicure')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  held_until timestamptz,
  hold_token text,
  UNIQUE (salon, starts_at),
  CHECK ((held_until IS NULL) = (hold_token IS NULL))
)`;
const result = await sql`WITH inserted AS (
  INSERT INTO jld_dev2_slots (salon, service, starts_at, ends_at)
  SELECT salon, service, starts_at, starts_at + minutes * interval '1 minute'
  FROM (
    SELECT salon, service, minutes,
      (day::date + hour) AT TIME ZONE 'America/Mexico_City' AS starts_at
    FROM generate_series(
      (now() AT TIME ZONE 'America/Mexico_City')::date + 1,
      (now() AT TIME ZONE 'America/Mexico_City')::date + 21,
      interval '1 day'
    ) AS dates(day)
    CROSS JOIN (VALUES ('santa-fe'), ('polanco')) AS salons(salon)
    CROSS JOIN (VALUES
      ('corte', time '10:00', 45), ('peinado', time '11:00', 45),
      ('barberia', time '12:00', 30), ('manicure', time '13:00', 45),
      ('corte', time '15:00', 45), ('peinado', time '16:00', 45),
      ('barberia', time '17:00', 30), ('manicure', time '18:00', 45)
    ) AS schedule(service, hour, minutes)
    WHERE extract(isodow FROM day) BETWEEN 2 AND 6
  ) AS slots
  ON CONFLICT (salon, starts_at) DO NOTHING
  RETURNING id
) SELECT count(*)::int AS count FROM inserted`;
console.log(`New JLD test slots: ${result[0].count}.`);

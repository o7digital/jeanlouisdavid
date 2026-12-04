import { mkdtemp, mkdir, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import deployment from "./deployment.json" with { type: "json" };

if (
  process.env.PUBLIC_URL !== deployment.directusUrl ||
  !process.env.WEBSITE_READ_TOKEN
)
  throw new Error("Run with the JLD Directus dev service variables.");
process.env.DIRECTUS_URL = deployment.directusUrl;
process.env.DIRECTUS_READ_TOKEN = process.env.WEBSITE_READ_TOKEN;
const build = spawnSync("npm", ["run", "build"], {
  stdio: "inherit",
  env: process.env,
});
if (build.status !== 0) process.exit(build.status || 1);
const stage = await mkdtemp(join(tmpdir(), "jld-studio-"));
try {
  // Upload a minimal allowlist, including generated preview sources, never .env or .vercel.
  for (const path of [
    "cms/content.mjs",
    "cms/.snapshot/pages.json",
    "cms/studio/server.mjs",
    "cms/studio/marketing.mjs",
    "cms/studio/editorial.mjs",
    "cms/studio/Dockerfile",
    "cms/studio/package.json",
    "cms/studio/package-lock.json",
    "cms/studio/public",
  ]) {
    await mkdir(dirname(join(stage, path)), { recursive: true });
    await cp(path, join(stage, path), { recursive: true });
  }
  await cp("dist/_astro", join(stage, "cms/studio/assets/_astro"), {
    recursive: true,
    filter: (path) => !path.endsWith(".js"),
  });
  await cp(
    "public/marketing-site.css",
    join(stage, "cms/studio/assets/marketing-site.css"),
  );
  const deploy = spawnSync(
    "railway",
    [
      "up",
      stage,
      "--path-as-root",
      "--project",
      deployment.projectId,
      "--environment",
      deployment.environment,
      "--service",
      deployment.studioServiceId,
      "--detach",
      "--message",
      "JLD Studio " + new Date().toISOString(),
    ],
    { stdio: "inherit" },
  );
  if (deploy.status !== 0) process.exitCode = deploy.status || 1;
} finally {
  await rm(stage, { recursive: true, force: true });
}

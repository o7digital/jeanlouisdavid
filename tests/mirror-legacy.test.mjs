import test from "node:test";
import assert from "node:assert/strict";
import { getMirroredPage } from "../src/lib/mirror.ts";
test("static pages retain their scripts without calling the absent WordPress guest cache endpoint", () => {
  for (const path of ["/", "/servicios/", "/contacto/"]) {
    const page = getMirroredPage(path);
    assert(!page.headHtml.includes("guest.vary.php"));
    assert(!page.bodyHtml.includes("guest.vary.php"));
    assert(page.bodyHtml.includes("<script"));
  }
});

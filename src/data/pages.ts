import { readCmsCollection } from "../lib/directus";
import type { Locale } from "../lib/i18n";

export type CmsPage = {
  title?: string | null;
  slug?: string | null;
  route?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  heroTitle?: string | null;
  locale?: string | null;
};

function normalizeRoute(route: string): string {
  if (!route || route === "/") return "/";
  return `/${route.replace(/^\/|\/$/g, "")}/`;
}

export async function getCmsPageByRoute(
  route: string,
  locale: Locale,
): Promise<CmsPage | null> {
  const normalizedRoute = normalizeRoute(route);
  const pages = await readCmsCollection<CmsPage>("pages");

  return (
    pages.find((page) => {
      const pageLocale = page.locale?.trim();
      return (
        normalizeRoute(page.route ?? "") === normalizedRoute &&
        (pageLocale || "es") === locale
      );
    }) ?? null
  );
}

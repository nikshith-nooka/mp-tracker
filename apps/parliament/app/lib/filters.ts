import type { Filters } from "./search.ts";

/** Search filters from a URL; unknown values are kept and simply match nothing. */
export function readFilters(url: URL): Filters & { page: number } {
  const g = (k: string) => (url.searchParams.get(k) ?? "").trim();
  return {
    q: g("q"),
    ministry: g("ministry"),
    member: g("member"),
    kind: g("kind"),
    date: g("date"),
    page: Number(g("page")) || 1,
  };
}

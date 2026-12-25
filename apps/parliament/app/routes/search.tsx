import { Link } from "react-router";
import { readFilters } from "../lib/filters";
import { plural, searchHref } from "../lib/format";
import { ix } from "../lib/index.server";
import { search } from "../lib/search";
import { SearchForm } from "../search-form";
import { QuestionList, Shell } from "../shell";
import type { Route } from "./+types/search";

export function loader({ request }: Route.LoaderArgs) {
  const { page, ...filters } = readFilters(new URL(request.url));
  const memberIndex = ix.bySlug.member.get(filters.member);
  const member =
    memberIndex === undefined ? undefined : ix.members[memberIndex];
  return {
    filters,
    result: search(ix, filters, page),
    options: {
      dates: ix.dates,
      ministries: ix.ministries,
      member: member && { slug: member.slug, name: member.name },
    },
  };
}

export function meta({ data }: Route.MetaArgs): Route.MetaDescriptors {
  const q = data?.filters.q;
  return [
    {
      title: q
        ? `“${q}”: search | MP Tracker`
        : "Search questions | MP Tracker",
    },
    {
      name: "description",
      content:
        "Search Rajya Sabha questions and answers by word, member, ministry or day.",
    },
    { name: "robots", content: "noindex" },
  ];
}

export default function Search({ loaderData }: Route.ComponentProps) {
  const { filters, result, options } = loaderData;
  const { total, page, pages, questions } = result;
  const status = result.onlyCommon
    ? "Those words are in nearly every question. Add a more specific word, or pick a ministry or day."
    : total === 0
      ? "No questions match. Try fewer words, or remove a filter."
      : `${plural(total, "question")} found${pages > 1 ? `, page ${page} of ${pages}` : ""}.`;
  return (
    <Shell>
      <h1 className="title" id="find">
        Search questions
      </h1>
      <SearchForm headingId="find" filters={filters} options={options} />
      <p role="status" className="status">
        {status}
        {result.ignored.length > 0 && !result.onlyCommon && (
          <> Left out as too common: {result.ignored.join(", ")}.</>
        )}
      </p>
      <QuestionList questions={questions} />
      {pages > 1 && (
        <nav aria-label="Result pages" className="pager">
          {page > 1 && (
            <Link to={searchHref({ ...filters, page: page - 1 })} rel="prev">
              Previous page
            </Link>
          )}
          {page < pages && (
            <Link to={searchHref({ ...filters, page: page + 1 })} rel="next">
              Next page
            </Link>
          )}
        </nav>
      )}
    </Shell>
  );
}

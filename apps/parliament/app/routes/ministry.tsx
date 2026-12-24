import { data, Link } from "react-router";
import { plural, searchHref } from "../lib/format";
import { ix } from "../lib/index.server";
import { KIND_LABEL } from "../lib/record";
import { countBy } from "../lib/search";
import { COVERAGE, CountTable, KIND_ORDER, Shell, Timeline } from "../shell";
import type { Route } from "./+types/ministry";

const TIMELINE_MAX = 60;

export function loader({ params }: Route.LoaderArgs) {
  const i = ix.bySlug.ministry.get(params.slug);
  if (i === undefined) throw data(null, { status: 404 });
  const ministry = ix.ministries[i]!;
  const questions = ix.questions.filter(
    (q) => q.ministry.slug === ministry.slug,
  );
  const byKind = countBy(questions, (q) => q.kind);
  return {
    ministry,
    total: questions.length,
    // ponytail: the newest TIMELINE_MAX only, so the biggest ministry (281
    // questions) stays a light page inside 10 ms of CPU; the rest are a link
    // to the paged search. Page the timeline itself if that link isn't enough.
    questions: questions.slice(0, TIMELINE_MAX),
    kinds: KIND_ORDER.filter((k) => byKind.has(k)).map((k) => ({
      key: k,
      label: KIND_LABEL[k],
      count: byKind.get(k)!,
    })),
  };
}

export function meta({ data }: Route.MetaArgs): Route.MetaDescriptors {
  return [
    {
      title: `Ministry of ${data?.ministry.name ?? ""}: questions | MP Tracker`,
    },
  ];
}

export default function Ministry({ loaderData }: Route.ComponentProps) {
  const { ministry, total, questions, kinds } = loaderData;
  return (
    <Shell>
      <h1 className="title">Ministry of {ministry.name}</h1>
      <p className="lede">
        {plural(total, "question")} answered by this ministry. {COVERAGE}.
      </p>
      <p>
        <Link to={searchHref({ ministry: ministry.slug })}>
          Search within this ministry’s questions
        </Link>
      </p>
      <div className="tables">
        <CountTable caption="By kind of question" head="Kind" rows={kinds} />
      </div>
      <h2>Questions by sitting day</h2>
      <Timeline questions={questions} />
      {total > questions.length && (
        <p className="browse__more">
          These are the newest {questions.length}.{" "}
          <Link to={searchHref({ ministry: ministry.slug })}>
            All {plural(total, "question")}, page by page
          </Link>
        </p>
      )}
    </Shell>
  );
}

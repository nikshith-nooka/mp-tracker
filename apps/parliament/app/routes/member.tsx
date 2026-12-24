import { data, Link } from "react-router";
import { plural, searchHref } from "../lib/format";
import { ix } from "../lib/index.server";
import { KIND_LABEL } from "../lib/record";
import { countBy } from "../lib/search";
import { COVERAGE, CountTable, KIND_ORDER, Shell, Timeline } from "../shell";
import type { Route } from "./+types/member";

export function loader({ params }: Route.LoaderArgs) {
  const i = ix.bySlug.member.get(params.slug);
  if (i === undefined) throw data(null, { status: 404 });
  const member = ix.members[i]!;
  const questions = ix.questions.filter((q) =>
    q.members.some((m) => m.slug === member.slug),
  );
  const byKind = countBy(questions, (q) => q.kind);
  const byMinistry = countBy(questions, (q) => q.ministry.slug);
  return {
    member,
    questions,
    kinds: KIND_ORDER.filter((k) => byKind.has(k)).map((k) => ({
      key: k,
      label: KIND_LABEL[k],
      count: byKind.get(k)!,
    })),
    ministries: ix.ministries
      .filter((m) => byMinistry.has(m.slug))
      .map((m) => ({
        key: m.slug,
        name: m.name,
        count: byMinistry.get(m.slug)!,
      })),
  };
}

export function meta({ data }: Route.MetaArgs): Route.MetaDescriptors {
  return [
    { title: `${data?.member.name ?? "Member"}: questions | MP Tracker` },
  ];
}

export default function Member({ loaderData }: Route.ComponentProps) {
  const { member, questions, kinds, ministries } = loaderData;
  const others = member.variants.filter((v) => v !== member.name);
  return (
    <Shell>
      <h1 className="title">{member.name}</h1>
      <p className="lede">
        {plural(questions.length, "question")} in the Report name this member,
        alone or with others. {COVERAGE}. These are counts of questions, not a
        measure of a member’s work.
      </p>
      {others.length > 0 && (
        <p className="aside">Also printed as: {others.join("; ")}.</p>
      )}
      <p>
        <Link to={searchHref({ member: member.slug })}>
          Search within this member’s questions
        </Link>
      </p>
      <div className="tables">
        <CountTable caption="By kind of question" head="Kind" rows={kinds} />
        <CountTable
          caption="By ministry (alphabetical)"
          head="Ministry"
          rows={ministries.map((m) => ({
            key: m.key,
            count: m.count,
            label: <Link to={`/ministries/${m.key}`}>{m.name}</Link>,
          }))}
        />
      </div>
      <h2>Questions by sitting day</h2>
      <Timeline questions={questions} />
    </Shell>
  );
}

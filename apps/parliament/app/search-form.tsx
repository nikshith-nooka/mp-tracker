import { Form, Link } from "react-router";
import { longDate, searchHref } from "./lib/format";
import { KIND_LABEL } from "./lib/record";
import { MAX_QUERY, type Filters } from "./lib/search";
import { KIND_ORDER } from "./shell";

export type FormOptions = {
  dates: string[];
  ministries: { slug: string; name: string }[];
  /** The member filter, when one is set (from a member page). */
  member?: { slug: string; name: string };
};

/** A plain GET form: searching works without JavaScript. */
export function SearchForm({
  filters,
  options,
  headingId,
}: {
  filters: Filters;
  options: FormOptions;
  headingId?: string;
}) {
  const { member } = options;
  return (
    <Form
      method="get"
      action="/search"
      role="search"
      aria-labelledby={headingId}
      className="finder"
    >
      <div className="finder__words">
        <label htmlFor="q">Words, a member’s name or a ministry</label>
        <div className="finder__row">
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={filters.q}
            maxLength={MAX_QUERY}
            autoComplete="off"
            placeholder="e.g. railway safety, Derek O’Brien, coal"
          />
          <button type="submit">Search questions</button>
        </div>
      </div>
      <fieldset className="finder__filters">
        <legend>Narrow down</legend>
        <label>
          Ministry
          <select name="ministry" defaultValue={filters.ministry}>
            <option value="">Any ministry</option>
            {options.ministries.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kind of question
          <select name="kind" defaultValue={filters.kind}>
            <option value="">Any kind</option>
            {KIND_ORDER.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sitting day
          <select name="date" defaultValue={filters.date}>
            <option value="">Any day</option>
            {options.dates.map((d) => (
              <option key={d} value={d}>
                {longDate(d)}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      {member && (
        <p className="finder__member">
          <input type="hidden" name="member" value={member.slug} />
          Only questions asked by {member.name}.{" "}
          <Link to={searchHref({ ...filters, member: undefined })}>
            Search all members
          </Link>
        </p>
      )}
    </Form>
  );
}

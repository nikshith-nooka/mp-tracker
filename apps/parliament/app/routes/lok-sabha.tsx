import { Shell } from "../shell";
import type { Route } from "./+types/lok-sabha";

export const LS_QUESTIONS =
  "https://sansad.in/ls/questions/questions-and-answers";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Lok Sabha questions | MP Tracker" }];
}

export default function LokSabha() {
  return (
    <Shell paper="lok-sabha">
      <h1 className="title">Lok Sabha questions are on sansad.in</h1>
      <div className="prose">
        <p>
          This site doesn’t reproduce Lok Sabha questions or answers, and stores
          no Lok Sabha data. The Lok Sabha’s pages say their contents “may not
          be reproduced partially or fully, without due permission”, and its
          eLibrary says “All copyrights are reserved with the Lok Sabha
          Secretariat”.
        </p>
        <p>
          A request for permission to the Lok Sabha Secretariat has been drafted
          but not sent. Until permission is given, read Lok Sabha questions and
          answers on the official site:
        </p>
        <p>
          <a
            href={LS_QUESTIONS}
            target="_blank"
            rel="noopener noreferrer"
            className="outlink"
          >
            Lok Sabha questions and answers on sansad.in
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </div>
    </Shell>
  );
}

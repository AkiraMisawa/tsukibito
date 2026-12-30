import { useMemo } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { stateOf } from "../shared/chatState.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { formatMoment, toMinute } from "./dates.ts";
import { Grid, type Column } from "./Grid.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople, workerOn, type People } from "./people.ts";
import { chatLink } from "./place.ts";
import { describeReview } from "./requests.ts";
import { StateChip } from "./State.tsx";

export type RequestColumn = keyof Texts["requests"]["columns"];

type Props = {
  label: string;
  chats: ChatSummary[];
  /** Keep the same array between renders. */
  columns: RequestColumn[];
  /** Names of projects by their id, for that column */
  projects?: Map<string, string>;
  /** Tokens by the id of the conversation, for that column */
  tokens?: Map<string, number>;
  maxRows?: number;
};

/** Conversations as a table. A title opens one. */
export default function RequestGrid(props: Props) {
  const { label, chats, columns, projects, tokens, maxRows } = props;
  const texts = useTexts();
  const language = useLanguage();
  const people = usePeople();
  const shown = useMemo(() => {
    const all = describeColumns(texts, language, people, projects, tokens);
    return columns.map((name) => ({ name, header: texts.requests.columns[name], ...all[name] }));
  }, [texts, language, people, projects, tokens, columns]);
  return <Grid label={label} rows={chats} columns={shown} maxRows={maxRows} />;
}

type Description = Omit<Column<ChatSummary>, "name" | "header">;

function describeColumns(
  texts: Texts,
  language: string,
  people: People,
  projects?: Map<string, string>,
  tokens?: Map<string, number>,
): Record<RequestColumn, Description> {
  return {
    state: {
      value: (chat) => {
        const state = stateOf(chat);
        return state && texts.states[state];
      },
      render: (chat) => {
        const state = stateOf(chat);
        return state && <StateChip state={state} />;
      },
      least: 8,
    },
    expert: { value: ({ request }) => people(workerOn(request)).name, least: 11, from: 37 },
    project: { value: ({ project }) => project && projects?.get(project), least: 11, from: 61 },
    title: {
      value: ({ title }) => title,
      link: ({ id }) => chatLink(id),
      least: 13,
      share: 1.15,
    },
    pullRequest: {
      value: ({ request }) => {
        const { repository, number } = request?.review ?? {};
        return repository && texts.review.name(repository, number!);
      },
      least: 11,
      from: 37,
    },
    conclusion: {
      value: ({ excerpt, request }) =>
        excerpt ??
        (request?.problem ? explain(texts, request.problem) : (describeReview(request, texts) ?? request?.conclusion)),
      least: 11.5,
      share: 1.1,
      from: 51,
    },
    origin: {
      value: ({ request }) => {
        const { origins } = texts.requests;
        if (request?.trigger || request?.automatic) return origins.automatic;
        if (request?.helps || request?.apart) return origins.expert;
        return request?.askedBy ? people().name : origins.user;
      },
      least: 7.5,
      from: 64,
    },
    updatedAt: {
      value: ({ updatedAt }) => toMinute(updatedAt),
      format: (value) => formatMoment(String(value), language),
      least: 9,
      from: 28,
    },
    tokens: {
      type: "number",
      value: ({ id }) => tokens?.get(id),
      format: (value) => value.toLocaleString(language),
      least: 7.5,
      from: 45,
    },
  };
}

import { useState, type ReactNode } from "react";
import type { ChatSummary, Expert, ExpertRequest, ModelOption } from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import { explain } from "../shared/problems.ts";
import { ChatList } from "./ChatList.tsx";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";

const FILTERS = [null, "waiting", "working", "done"] as const;

type Props = {
  expert: Expert;
  chats: ChatSummary[];
  models: ModelOption[];
  onModelChange: (model: string | null, effort: Effort | null) => void;
  onDelete: (id: string) => void;
  /** Its automatic work */
  children: ReactNode;
};

/** An expert and the requests it has had */
export function ExpertPage({ expert, chats, models, onModelChange, onDelete, children }: Props) {
  const texts = useTexts();
  const [filter, setFilter] = useState<ExpertRequest["state"] | null>(null);
  const requests = chats.filter(({ request }) => request?.expert === expert.id);
  const shown = requests.filter(({ request }) => !filter || request!.state === filter);

  return (
    <main>
      <div className="page">
        <h2>{expert.name}</h2>
        <p>{expert.description}</p>
        {expert.problem && <p className="notice">{texts.expert.problem(explain(texts, expert.problem))}</p>}
        {!expert.problem && (
          <div className="model">
            <label>
              {texts.composer.model}
              <ModelPicker
                options={models}
                value={expert.model ?? ""}
                noneLabel={texts.expert.sameModel}
                onChange={(model) => onModelChange(model || null, expert.effort)}
              />
            </label>
            <EffortPicker
              offered={offeredEfforts(models, expert.model)}
              value={expert.effort}
              noneLabel={texts.expert.usualEffort}
              onChange={(effort) => onModelChange(expert.model, effort)}
            />
          </div>
        )}
        {children}
        <div className="filters" role="group" aria-label={texts.expert.filter}>
          {FILTERS.map((state) => (
            <button
              key={state}
              type="button"
              className="quiet"
              aria-pressed={filter === state}
              onClick={() => setFilter(state)}
            >
              {state ? texts.states[state] : texts.expert.all}
            </button>
          ))}
        </div>
        {shown.length === 0 && !expert.problem && (
          <p className="none">
            {requests.length === 0 ? texts.expert.noRequests : texts.expert.noMatches}
          </p>
        )}
        <ChatList chats={shown} onDelete={onDelete} />
      </div>
    </main>
  );
}

import type { Expert, ModelOption } from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import { explain } from "../shared/problems.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";

type Props = {
  expert: Expert;
  models: ModelOption[];
  onModelChange: (model: string | null, effort: Effort | null) => void;
};

/** How an expert works. The rest of its settings is changed in its file. */
export function ExpertSettings({ expert, models, onModelChange }: Props) {
  const texts = useTexts();
  const { id, description, model, effort, problem } = expert;
  return (
    <main>
      <div className="column settings">
        {problem ? (
          <p className="notice error">{texts.expert.problem(explain(texts, problem))}</p>
        ) : (
          <section>
            <label>
              {texts.composer.model}
              <ModelPicker
                options={models}
                value={model ?? ""}
                noneLabel={texts.expert.sameModel}
                onChange={(model) => onModelChange(model || null, effort)}
              />
            </label>
            <EffortPicker
              offered={offeredEfforts(models, model)}
              value={effort}
              noneLabel={texts.expert.usualEffort}
              onChange={(effort) => onModelChange(model, effort)}
            />
          </section>
        )}
        <section>
          {description && (
            <>
              <h2>{texts.expert.description}</h2>
              <p>{description}</p>
            </>
          )}
          <small>{texts.expert.descriptionHint(`${id}/EXPERT.md`)}</small>
        </section>
      </div>
    </main>
  );
}

import { lazy, Suspense, useMemo, useState } from "react";
import type { ChatSummary, Models } from "../shared/chat.ts";
import type { ConfigFile } from "../shared/config.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { createReview, toProblem } from "./api.ts";
import { useGo } from "./beside.ts";
import { Composer } from "./Composer.tsx";
import { EffortPicker } from "./EffortPicker.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { PageMain } from "./PageMain.tsx";
import { chatLink, pageLink } from "./place.ts";
import type { RequestColumn } from "./RequestGrid.tsx";
import { byUrgency } from "./requests.ts";
import { WaitingReviews } from "./WaitingReviews.tsx";

const RequestGrid = lazy(() => import("./RequestGrid.tsx"));

const COLUMNS: RequestColumn[] = ["state", "title", "pullRequest", "conclusion", "updatedAt"];

type Props = {
  chats: ChatSummary[];
  models: Models | null;
  settings?: ConfigFile;
  /** What the agent may use per day for reviews that it begins by itself */
  tokensPerDay?: number;
  /** Loads the overview again. */
  onChange: () => Promise<void>;
};

/** All reviews of pull requests, and a place to ask for one */
export function ReviewsPage({ chats, models, settings, tokensPerDay, onChange }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.review;
  const go = useGo();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [picked, setPicked] = useState<string>();
  const [pickedEffort, setPickedEffort] = useState<Effort | null>();
  const reviews = useMemo(() => byUrgency(chats.filter(({ request }) => request?.review)), [chats]);

  const options = models?.options ?? [];
  const { id: model, efforts = [] } = options.find(({ id }) => id === picked) ?? options[0] ?? {};
  const wanted = pickedEffort === undefined ? settings?.defaultEffort : pickedEffort;
  const effort = closestEffort(wanted, efforts);

  /** Returns whether the review has begun. */
  async function begin(text: string, files: File[]): Promise<boolean> {
    setProblem(null);
    try {
      const id = await createReview(text, model!, effort, files);
      await onChange();
      go(chatLink(id));
      return true;
    } catch (error) {
      setProblem(toProblem(error));
      return false;
    }
  }

  return (
    <>
      <PageMain className="sheet">
        <p>
          {texts.intro} {texts.standardsHint} <a href={pageLink("standards")}>{texts.changeStandards}</a>
        </p>
        <WaitingReviews
          version={reviews.map(({ id, request }) => `${id} ${request!.review!.sent}`).join()}
          tokensPerDay={tokensPerDay}
          onBegin={model ? (url) => begin(url, []) : undefined}
        />
        {reviews.length === 0 ? (
          <p className="dim">{texts.none}</p>
        ) : (
          <Suspense>
            <RequestGrid label={allTexts.tabs.reviews} chats={reviews} columns={COLUMNS} />
          </Suspense>
        )}
      </PageMain>
      <footer>
        {problem && (
          <p className="notice error" role="alert">
            {explain(allTexts, problem)}
          </p>
        )}
        <Composer
          place="review"
          placeholder={texts.address}
          running={false}
          disabled={!model}
          onSend={begin}
          onStop={() => {}}
        >
          <ModelPicker options={options} value={model} onChange={setPicked} />
          <EffortPicker offered={efforts} value={effort} onChange={setPickedEffort} />
        </Composer>
      </footer>
    </>
  );
}

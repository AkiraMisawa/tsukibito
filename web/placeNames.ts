import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import type { Place } from "./place.ts";
import { listOf } from "./ProjectPart.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { Overview } from "./useOverview.ts";

/** Names pages of the app, as links to them do. What a project or an expert keeps has only the name of its file */
export function usePlaceNames({ chats, projects, tasks }: Overview): (place: Place) => string {
  const { tabs, sidebar, project: projectTexts, standards, shown } = useTexts();
  const { today, nameDay } = useTaskTexts();
  const people = usePeople();
  const nameIn = (all: { id: string; name: string }[], id: string) => all.find((one) => one.id === id)?.name;
  const nameFile = (file: string) => file.split("/").at(-1)!;

  return (place) => {
    switch (place.kind) {
      case "chat":
        return chats.find(({ id }) => id === place.id)?.title ?? "";
      case "project":
        if (place.file && place.view !== "settings") return nameFile(place.file);
        // Without a view of its own, it shows what there is of the project.
        return [nameIn(projects, place.id), projectTexts.views[place.view === "settings" ? "settings" : listOf(place.view)]]
          .filter(Boolean)
          .join(" · ");
      case "expert":
        return place.file ? nameFile(place.file) : `${people(place.id).name} · ${tabs[place.tab]}`;
      case "tasks":
        return tasks?.tasks.find(({ id }) => id === place.task)?.title ?? tabs.tasks;
      case "day":
        return shown.day(nameDay(place.day ?? today));
      case "results":
        return place.file ? nameFile(place.file) : tabs.results;
      case "requests":
        return tabs.allRequests;
      case "settings":
        return sidebar.settings;
      case "standards":
        return standards.title;
      case "archive":
        return projectTexts.archiveTitle;
      case "week":
      case "reviews":
      case "triggers":
      case "usage":
        return tabs[place.kind];
      default:
        return "";
    }
  };
}

import type { Question } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";

/** The question in one sentence */
export function ask(question: Question, { approval: texts, manager }: Texts): string {
  switch (question.kind) {
    case "page":
      return texts.page;
    case "browser":
      return question.does ? texts.browserDoes : texts.browser;
    case "signIn":
      return texts.signIn(question.site);
    case "tool":
      return texts.tool;
    case "write":
      return texts.write;
    case "expert":
      return texts.expert(question.name);
    case "trigger":
      return texts.trigger(question.name);
    case "operation":
      return texts.operation;
    case "comments":
      return texts.comments(question.name ?? manager);
    case "repository":
      return texts.repository;
    case "command":
      return question.said ? texts.commandOutside : texts.command;
    case "folder":
      return question.isFile ? texts.file : texts.folder;
    case "network":
      return texts.network;
    case "standard":
      return texts.standard;
    case "change":
      return question.again ? texts.changeAgain : texts.change;
  }
}

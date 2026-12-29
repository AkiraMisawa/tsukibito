import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { localDay } from "../shared/days.ts";
import type { PricedUsage, UsageRecord } from "../shared/usage.ts";
import type { Config } from "./config.ts";
import { readIfExists, writeJson } from "./files.ts";

/** The price of a GitHub Copilot AI credit in US dollars */
const CREDIT_PRICE = 0.01;
const PRICE_UNIT = 1_000_000;
const MONTH_FILE = /^(\d{4}-\d{2})\.json$/;

/**
 * Keeps what was spent on what, in one file per month. The records stay when a conversation is
 * deleted, so that the totals remain right.
 */
export class UsageLog {
  readonly #directory: string;

  constructor(directory: string) {
    this.#directory = directory;
    mkdirSync(directory, { recursive: true });
  }

  add(usage: Omit<UsageRecord, "day">, now = new Date()): void {
    const added = { day: localDay(now), ...usage };
    const month = added.day.slice(0, "yyyy-mm".length);
    const records = this.read(month);
    const same = records.find((record) => keyOf(record) === keyOf(added));
    if (same) {
      same.input += added.input;
      same.cached += added.cached;
      same.output += added.output;
      same.credits += added.credits;
      if (added.unreported) same.unreported = (same.unreported ?? 0) + added.unreported;
      if (added.dollars) same.dollars = (same.dollars ?? 0) + added.dollars;
    } else {
      records.push(added);
    }
    writeJson(this.#path(month), records);
  }

  /** Counts what was used in conversations for the project that they have moved to. */
  move(chatIds: string[], project: string | undefined): void {
    for (const month of this.months()) {
      const records = this.read(month);
      const moved = records.filter(({ chatId }) => chatIds.includes(chatId));
      if (moved.length === 0) continue;
      for (const record of moved) record.project = project;
      writeJson(this.#path(month), records);
    }
  }

  /** Tokens that conversations have used, all of them together */
  total(chatIds: string[]): number {
    return this.months()
      .flatMap((month) => this.read(month))
      .filter(({ chatId }) => chatIds.includes(chatId))
      .reduce((sum, { input, output }) => sum + input + output, 0);
  }

  /** Newest first */
  months(): string[] {
    return readdirSync(this.#directory)
      .flatMap((name) => MONTH_FILE.exec(name)?.[1] ?? [])
      .sort()
      .reverse();
  }

  read(month: string): UsageRecord[] {
    return JSON.parse(readIfExists(this.#path(month)) ?? "[]");
  }

  #path(month: string): string {
    return join(this.#directory, `${month}.json`);
  }
}

export function withCost(record: UsageRecord, prices: Config["prices"]): PricedUsage {
  if (record.provider === "copilot") {
    const isUnknown = record.credits === 0 && record.unreported;
    return { ...record, cost: isUnknown ? null : record.credits * CREDIT_PRICE };
  }
  if (record.provider === "claude") {
    return { ...record, cost: record.plan ? 0 : (record.dollars ?? 0) };
  }
  const price = prices[record.model];
  if (!price) return { ...record, cost: null };
  const { input, cached, output } = record;
  const cost = (input - cached) * price.input + cached * price.cached + output * price.output;
  return { ...record, cost: cost / PRICE_UNIT };
}

function keyOf({ day, chatId, model, provider, plan, automatic, onComments }: UsageRecord): string {
  return JSON.stringify([day, chatId, model, provider, plan, automatic, onComments]);
}

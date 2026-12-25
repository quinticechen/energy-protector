export type AiStep = "propose" | "label";

export interface AiUsageRow {
  createdAt: string;
  email: string;
  step: AiStep;
  channels: number;
}

/** One press of the button is several requests at nearly the same time. */
const SAME_RUN_MS = 10 * 60_000;

/** Joins the requests of one run. Rows must be newest first; failed requests cost nothing and are left out. */
export function groupUsage(rows: AiUsageRow[]): AiUsageRow[] {
  const groups: AiUsageRow[] = [];
  let previous: AiUsageRow | undefined;
  for (const row of rows) {
    if (row.channels === 0) continue;
    const group = groups.at(-1);
    const sameRun =
      row.step === "label" &&
      previous?.step === "label" &&
      previous.email === row.email &&
      Date.parse(previous.createdAt) - Date.parse(row.createdAt) < SAME_RUN_MS;
    // The run is dated by its first request.
    if (group && sameRun) Object.assign(group, { channels: group.channels + row.channels, createdAt: row.createdAt });
    else groups.push({ ...row });
    previous = row;
  }
  return groups;
}

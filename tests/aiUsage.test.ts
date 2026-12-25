import { test } from "node:test";
import assert from "node:assert/strict";
import { groupUsage, type AiUsageRow } from "../src/lib/aiUsage.ts";

const row = (time: string, step: AiUsageRow["step"], channels: number, email = "a@example.com"): AiUsageRow => ({ createdAt: `2026-12-24T${time}Z`, step, channels, email });

test("AI usage: the requests of one labelling run become one line", () => {
  const groups = groupUsage([
    row("15:00:00", "label", 5),
    row("12:01:16", "label", 16),
    row("12:01:05", "label", 0),
    row("12:01:00", "label", 25),
    row("12:00:30", "label", 7, "b@example.com"),
    row("12:00:00", "propose", 41),
    row("11:59:00", "propose", 41),
  ]);
  assert.deepEqual(
    groups.map(({ createdAt, step, channels }) => [createdAt.slice(11, 19), step, channels]),
    [["15:00:00", "label", 5], ["12:01:00", "label", 41], ["12:00:30", "label", 7], ["12:00:00", "propose", 41], ["11:59:00", "propose", 41]],
  );
});

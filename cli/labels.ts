// Label suggestions: Claude Code reads the unlabelled channels, writes a file of
// suggestions, and an admin reviews them in the UI (標籤). Nothing here enables a channel.
import { readFileSync, writeFileSync } from "node:fs";
import { loadLabelData, saveSuggestions, type LabelDatabase } from "../supabase/functions/_shared/labelData.ts";
import type { LabelledChannel, LabelSuggestion } from "../supabase/functions/_shared/labels.ts";

/** Writes the labels, the admin's past decisions (as examples) and the unlabelled channels to a file. */
export async function exportUnlabelled(db: LabelDatabase, file: string): Promise<void> {
  const { channels, topics, excludedLabels, corrections } = await loadLabelData(db);
  const byId = new Map(channels.map((channel) => [channel.channelId, channel]));
  const unlabelled = channels.filter((channel) => channel.state === "unlabelled");
  const examples = channels.filter((channel) => channel.state === "confirmed");
  const pending = channels.filter((channel) => channel.state === "pending");
  const brief = ({ channelId, name, count, samples }: LabelledChannel) => ({ channelId, name, count, sampleTitles: samples.map((sample) => sample.title) });
  const output = {
    labels: [
      ...topics.map(({ slug, name, description }) => ({ label: slug, name, description, excluded: false })),
      ...excludedLabels.map(({ slug, name, description }) => ({ label: slug, name, description, excluded: true })),
    ],
    examples: examples.map((channel) => ({ label: channel.label, whitelisted: channel.enabled, ...brief(channel) })),
    // Suggestions the admin changed, newest first: do not repeat these mistakes.
    corrections: corrections.flatMap(({ channelId, suggested, chosen }) => {
      const channel = byId.get(channelId);
      return channel ? [{ suggested, chosen, name: channel.name, sampleTitles: brief(channel).sampleTitles }] : [];
    }),
    // Suggested earlier and not reviewed: may be suggested again.
    pending: pending.map((channel) => ({ label: channel.label, ...brief(channel) })),
    unlabelled: unlabelled.map(brief),
  };
  writeFileSync(file, JSON.stringify(output, null, 1));
  console.log(`Wrote ${unlabelled.length} unlabelled and ${pending.length} pending channels, ${examples.length} examples and ${corrections.length} corrections to ${file}.`);
}

interface SuggestionFile {
  /** What made the suggestions, e.g. a model ID. */
  model: string;
  /** Name of this run, to compare runs later. */
  batch: string;
  suggestions: LabelSuggestion[];
}

/** Stores the suggestions of a JSON file (see SuggestionFile) for review. */
export async function suggestLabels(db: LabelDatabase, file: string): Promise<void> {
  const { model, batch, suggestions } = JSON.parse(readFileSync(file, "utf8")) as SuggestionFile;
  if (!model || !batch) throw new Error("The file needs a model and a batch name.");
  const { saved, rejected } = await saveSuggestions(db, await loadLabelData(db), { model, batch, suggestions });
  console.log(`Saved ${saved.length} suggestions for review in the UI (標籤); left out ${suggestions.length - saved.length}.`);
  for (const reason of rejected) console.log(`  ${reason}`);
}

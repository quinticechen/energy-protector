import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEGAL_DOCUMENTS } from "../src/lib/legal.ts";

type Texts = { [key: string]: string | Texts };
const read = (code: string) => JSON.parse(readFileSync(new URL(`../src/i18n/locales/${code}.json`, import.meta.url), "utf8")) as Texts;
const keys = (texts: Texts, path = ""): string[] => Object.entries(texts).flatMap(([key, value]) => (typeof value === "string" ? [`${path}${key}`] : keys(value, `${path}${key}.`)));
/** Plural forms differ between languages. */
const plain = (texts: Texts) => keys(texts).map((key) => key.replace(/_(one|other)$/, "")).filter((key, index, all) => all.indexOf(key) === index).sort();

test("every section of the legal documents is written in both languages", () => {
  const [zh, en] = [read("zh-TW"), read("en")];
  for (const texts of [zh, en]) {
    const legal = texts.legal as Texts;
    for (const [name, sections] of Object.entries(LEGAL_DOCUMENTS)) {
      const document = legal[name] as Texts;
      const expected = ["title", ...sections.flatMap((section) => [section, `${section}Title`])];
      assert.deepEqual(Object.keys(document).sort(), expected.sort(), name);
    }
  }
  assert.deepEqual(plain(zh), plain(en));
});

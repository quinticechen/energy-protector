// Writes public/licenses.txt: the licences of everything bundled into the site. Run after changing dependencies:
// node scripts/licenses.mjs [node_modules folder]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const modules = process.argv[2] ?? "node_modules";
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
const names = new Set();
const queue = Object.keys(lock[""].dependencies);
while (queue.length > 0) {
  const name = queue.pop();
  const entry = lock[`node_modules/${name}`];
  if (names.has(name) || !entry) continue;
  names.add(name);
  queue.push(...Object.keys(entry.dependencies ?? {}));
}

const MIT = `MIT License. Copyright (c) the authors of each package.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const texts = new Map();
for (const name of [...names].sort()) {
  const { version, license } = lock[`node_modules/${name}`];
  const folder = `${modules}/${name}`;
  const file = existsSync(folder) && readdirSync(folder).find((item) => /^licen[sc]e/i.test(item));
  if (!file && license !== "MIT") throw new Error(`No licence text for ${name} (${license})`);
  const text = file ? readFileSync(`${folder}/${file}`, "utf8").trim() : MIT;
  texts.set(text, [...(texts.get(text) ?? []), `${name}@${version} (${license})`]);
}
const line = "-".repeat(72);
// shadcn/ui is copied into src/components/ui, so it is not in the lock file.
const shadcn = `shadcn/ui (MIT)\n\n${MIT.replace("the authors of each package", "2023 shadcn")}`;
writeFileSync("public/licenses.txt", [shadcn, ...[...texts].map(([text, packages]) => `${packages.join("\n")}\n\n${text}`)].join(`\n\n${line}\n\n`) + "\n");
console.log(`${names.size} packages, ${texts.size} licence texts`);

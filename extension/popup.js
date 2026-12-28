const SITE = "https://energy-protector.vercel.app/viewers";
const NAMES_SHOWN = 5;
const text = (key, ...values) => chrome.i18n.getMessage(key, values.map(String));
const element = (id) => document.getElementById(id);

function add(parent, tag, content, className) {
  const child = parent.appendChild(document.createElement(tag));
  child.textContent = content;
  if (className) child.className = className;
  return child;
}

function name(button, label) {
  button.title = label;
  button.setAttribute("aria-label", label);
}

const list = (titles) => {
  const shown = titles.slice(0, NAMES_SHOWN).join("、");
  return titles.length > NAMES_SHOWN ? text("more", shown, titles.length) : shown;
};

function lastRun(item, { last }) {
  if (!last) {
    add(item, "p", text("neverRan"));
    return;
  }
  add(item, "p", text("lastRun", new Date(last.at).toLocaleString()));
  if (last.status !== "ok") add(item, "p", text(`status_${last.status}`), "problem");
  if (last.hidden.length > 0) add(item, "p", text("pressed", list(last.hidden)));
  else if (last.status === "ok" && last.missed.length > 0) add(item, "p", text("nothingFound"));
  if (last.missed.length > 0) add(item, "p", text("missed", list(last.missed)), "quiet");
}

async function show() {
  const { connections = [], run } = await chrome.storage.local.get(["connections", "run"]);
  element("empty").hidden = connections.length > 0;
  const items = element("connections");
  items.replaceChildren();
  for (const connection of connections) {
    const item = add(items, "li", "");
    const head = add(item, "div", "", "head");
    add(head, "strong", connection.name);
    add(head, "span", text(connection.valid ? "valid" : "invalid"), connection.valid ? "badge" : "badge ended");
    const remove = head.appendChild(element("remove-icon").content.firstElementChild.cloneNode(true));
    name(remove, text("remove", connection.name));
    remove.addEventListener("click", () => {
      remove.disabled = true;
      void chrome.runtime.sendMessage({ type: "disconnect", viewerId: connection.viewerId }).then(show);
    });
    if (!connection.valid) {
      add(item, "p", text("invalidHelp"), "problem");
      continue;
    }
    if (connection.account) add(item, "p", text("account", connection.account), "quiet");
    add(item, "p", connection.left > 0 ? text("waiting", connection.left) : text("nothingLeft"));
    lastRun(item, connection);
  }
  element("running").hidden = !run;
  element("running").textContent = run ? text("running", run.checked, run.hidden.length) : "";
  const canRun = connections.some((connection) => connection.valid);
  element("hint").hidden = !canRun || Boolean(run);
  element("run").hidden = !canRun;
  element("run").disabled = Boolean(run);
}

document.documentElement.lang = chrome.i18n.getUILanguage();
element("title").textContent = text("name");
element("empty").textContent = text("notConnected");
element("hint").textContent = text("runHint");
name(element("run"), text("run"));
name(element("open"), text("open"));
element("run").addEventListener("click", () => {
  element("run").disabled = true;
  void chrome.runtime.sendMessage({ type: "run" }).then(show);
});
element("open").addEventListener("click", () => void chrome.tabs.create({ url: SITE }));
chrome.storage.onChanged.addListener(show);

element("check").textContent = text("checking");
void show();
void chrome.runtime.sendMessage({ type: "check" }).then((answer) => {
  element("check").textContent = answer?.ok ? "" : text("checkFailed");
});

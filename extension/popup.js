const text = (key, ...values) => chrome.i18n.getMessage(key, values.map(String));
const element = (id) => document.getElementById(id);

async function show() {
  const { token, viewerName, run, last } = await chrome.storage.local.get(["token", "viewerName", "run", "last"]);
  element("title").textContent = text("name");
  element("actions").hidden = !token;
  element("run").disabled = Boolean(run);
  element("connection").textContent = token ? text("connectedTo", viewerName) : text("notConnected");
  element("last").textContent = !token ? "" : run ? text("running") : last ? text("lastRun", new Date(last.at).toLocaleString(), last.hidden, last.left) : text("neverRan");
  element("status").textContent = token && !run && last ? text(`status_${last.status}`) : "";
}

for (const id of ["run", "disconnect"]) {
  element(id).title = text(id);
  element(id).setAttribute("aria-label", text(id));
  element(id).addEventListener("click", () => {
    element(id).disabled = true;
    void chrome.runtime.sendMessage({ type: id }).then(show);
  });
}
chrome.storage.onChanged.addListener(show);
void show();

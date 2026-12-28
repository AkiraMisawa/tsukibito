import { heading } from "./text.js";
const show = (text) => (document.querySelector("#title").textContent = text);
show(heading);
import.meta.hot?.accept("./text.js", (next) => show(next.heading));
const find = async () => {
  const rows = await (await fetch(`/api/limits?name=${document.querySelector("#name").value}`)).json();
  document.querySelector("#rows").replaceChildren(...rows.map((row) => Object.assign(document.createElement("li"), { textContent: row })));
};
document.querySelector("#find").addEventListener("click", find);
find();

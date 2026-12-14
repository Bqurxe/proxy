const searchForm = document.querySelector("#searchForm");
const searchInput = document.querySelector("#searchInput");
const homeView = document.querySelector("#homeView");
const browserView = document.querySelector("#browserView");
const frame = document.querySelector("#browserFrame");
const addressInput = document.querySelector("#addressInput");
const homeButton = document.querySelector("#homeButton");
const themeButton = document.querySelector("#themeButton");

function resolveTarget(value) {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^(https?:\/\/)/i.test(trimmed)) return trimmed;
  if (/^(localhost|[\w-]+\.[\w.-]+)(\/.*)?$/i.test(trimmed) && !trimmed.includes(" ")) {
    return `https://${trimmed}`;
  }
  return `https://duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`;
}

function navigate(value) {
  const target = resolveTarget(value);
  if (!target) return;

  homeView.hidden = true;
  browserView.hidden = false;
  addressInput.value = target;
  frame.src = `/proxy?url=${encodeURIComponent(target)}`;
  history.pushState({ target }, "", `/?url=${encodeURIComponent(target)}`);
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  navigate(searchInput.value);
});

document.querySelectorAll("[data-url]").forEach((button) => {
  button.addEventListener("click", () => navigate(button.dataset.url));
});

document.querySelector("#browserGo").addEventListener("click", () => navigate(addressInput.value));
addressInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") navigate(addressInput.value);
});
document.querySelector("#reloadButton").addEventListener("click", () => {
  frame.src = frame.src;
});
document.querySelector("#backButton").addEventListener("click", () => {
  history.length > 1 ? history.back() : goHome();
});

function goHome() {
  frame.src = "about:blank";
  browserView.hidden = true;
  homeView.hidden = false;
  history.pushState({}, "", "/");
  searchInput.focus();
}
homeButton.addEventListener("click", goHome);

themeButton.addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("aurora-theme", document.body.classList.contains("light") ? "light" : "dark");
});

if (localStorage.getItem("aurora-theme") === "light") {
  document.body.classList.add("light");
}

window.addEventListener("popstate", (event) => {
  if (event.state?.target) navigate(event.state.target);
  else goHome();
});

const initialUrl = new URLSearchParams(location.search).get("url");
if (initialUrl) navigate(initialUrl);

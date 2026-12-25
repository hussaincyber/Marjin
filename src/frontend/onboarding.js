const steps = [...document.querySelectorAll(".step")];
const progress = document.querySelector("#progress-bar");
const back = document.querySelector("#back");
const next = document.querySelector("#next");
const skip = document.querySelector("#skip");
let index = 0;
function render() {
  steps.forEach((step, stepIndex) => step.classList.toggle("active", stepIndex === index));
  progress.style.width = `${((index + 1) / steps.length) * 100}%`;
  back.disabled = index === 0;
  back.style.opacity = index === 0 ? ".45" : "1";
  next.textContent = index === steps.length - 1 ? "Finish" : "Next";
  skip.textContent = index === steps.length - 1 ? "" : "Skip";
}
async function finish() { await window.marjin.completeOnboarding(true); }
back.addEventListener("click", () => { if (index > 0) { index -= 1; render(); } });
next.addEventListener("click", () => { if (index < steps.length - 1) { index += 1; render(); } else finish(); });
skip.addEventListener("click", finish);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") finish();
  if (event.key === "ArrowRight" && index < steps.length - 1) { index += 1; render(); }
  if (event.key === "ArrowLeft" && index > 0) { index -= 1; render(); }
});
render();

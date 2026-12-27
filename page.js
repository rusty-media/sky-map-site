// The parts of the page besides the sky: its colour, and the moving pictures of the app.
"use strict";

{
  const red = document.getElementById("red");
  red.addEventListener("click", () => {
    const on = document.documentElement.toggleAttribute("data-red");
    red.setAttribute("aria-pressed", String(on));
    red.textContent = on ? "Trả lại màu cũ" : "Đổi trang này sang đỏ";
    document.querySelector('meta[name="theme-color"]').content = on ? "#000000" : "#08090C";
    document.dispatchEvent(new Event("themechange"));
  });

  // Who wants less motion gets still pictures from the start, and can let them move.
  const films = [...document.querySelectorAll(".film")].map((image) => ({ image, moving: image.getAttribute("src"), still: image.dataset.still }));
  const button = document.getElementById("motion");
  let running = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const say = () => { button.textContent = running ? "Dừng ảnh động" : "Chạy ảnh động"; };
  button.addEventListener("click", () => {
    running = !running;
    for (const { image, moving, still } of films) {
      image.parentElement.querySelector("source")?.remove();
      image.src = running ? moving : still;
    }
    say();
  });
  button.hidden = false;
  say();
}

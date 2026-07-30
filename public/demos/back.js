// Shared demo behaviour. Two jobs, both small.
//
// 1. The demos are visual. Every link, button and form in them is styled and
//    present but inert — nothing navigates, nothing submits. The BACK chip is
//    the single exception.
// 2. BACK returns to Heft. Inside the deck's takeover it posts to the parent,
//    which shrinks the demo back into its plate with the rail untouched. Opened
//    directly (or with no JS at all) it is just a link to /#work.
(function () {
  var back = document.querySelector(".heft-back");
  var framed = window.parent !== window;

  // Framed means Heft is wrapping us — a plate preview, or the deck's full view.
  // Either way the deck draws the controls, so we draw none. Each demo also sets
  // this in an inline head script, which is what actually beats first paint;
  // this is the backstop.
  if (framed) document.documentElement.classList.add("heft-framed");

  document.addEventListener(
    "click",
    function (e) {
      var t = e.target.closest && e.target.closest("a, button, [type=submit], label, summary");
      if (!t) return;
      if (t === back) {
        if (!framed) return; // plain navigation back to the site
        e.preventDefault();
        window.parent.postMessage({ heft: "back" }, "*");
        return;
      }
      e.preventDefault();
    },
    false,
  );

  document.addEventListener("submit", function (e) {
    e.preventDefault();
  });

  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && framed) window.parent.postMessage({ heft: "back" }, "*");
  });

  // The deck hands focus over once the plate has finished growing.
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (d && d.heft === "focus-back" && back) back.focus();
  });
})();

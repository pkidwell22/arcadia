// Sizes the name and the figure at the top of the page. Leave this file as it is; change the words in index.html.
(() => {
  // plugins/_shared/letters.mjs
  function linesOf(name, width = (s) => s.length) {
    const words = String(name).trim().split(/\s+/);
    if (words.length < 2 || name.trim().length <= 9) return [words.join(" ")];
    const breaks = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]).map((pair) => ({ pair, w: Math.max(...pair.map(width)) }));
    const best = Math.min(...breaks.map((b) => b.w));
    return breaks.find((b) => b.w <= best * 1.15).pair;
  }
  var FACE = "Michelangelus, Georgia, serif";
  var TIGHT = -0.032;
  var pen = null;
  function measure(text) {
    pen ??= document.createElement("canvas").getContext("2d");
    pen.font = `400 100px ${FACE}`;
    const m = pen.measureText(text);
    const drop = m.actualBoundingBoxDescent / 100;
    return {
      width: m.width + TIGHT * 100 * text.length,
      up: m.fontBoundingBoxAscent,
      down: m.fontBoundingBoxDescent,
      hang: drop > 0.05 ? drop : 0,
      lead: -m.actualBoundingBoxLeft / 100
    };
  }
  var above = (top, size, height) => `inset(-1em -1em ${(top + size - height + 1).toFixed(2)}px)`;
  function fit(name, width, figure) {
    const lines = linesOf(name, (s) => measure(s).width), sizes = lines.map(measure), { up, down } = sizes[0], one = lines.length === 1;
    const stage = Math.round(Math.max(190, Math.min(560, width * (figure ? 0.449 : one ? 0.3 : 0.36)))), height = stage + (figure ? 0 : 44);
    const size = Math.min(stage * (one ? figure ? 0.665 : 0.82 : figure ? 0.375 : 0.46), width * (one ? figure?.room ?? 0.88 : figure ? figure.pair ?? 0.76 : 0.88) / (Math.max(...sizes.map((s) => s.width)) / 100));
    const base = (100 - up - down) / 200 + up / 100, hang = sizes.at(-1).hang * size;
    const last = Math.min(one ? height : height - stage * (figure ? 0.115 : 0.07), height - (hang && hang + 1));
    return { lines, height, size, base, hang, tops: lines.map((_, i) => last - (lines.length - 1 - i) * size * 0.9 - base * size) };
  }

  // plugins/_shared/site-hero.mjs
  function stand(hero) {
    const title = hero.querySelector("h1"), image = hero.querySelector("img"), name = title.textContent.trim().replace(/\s+/g, " ");
    const number = (key) => hero.dataset[key] === void 0 ? void 0 : Number(hero.dataset[key]);
    const figure = image && { x: number("x"), w: number("w"), room: number("room"), pair: number("pair") }, hangs = "hangs" in hero.dataset;
    const lines = [0, 1].map(() => {
      const span = document.createElement("span");
      span.className = "hero__line";
      span.setAttribute("aria-hidden", "true");
      return span;
    });
    title.setAttribute("aria-label", name);
    title.replaceChildren(...lines);
    hero.dataset.fitted = "";
    const draw = () => {
      const width = hero.clientWidth;
      if (!width) return;
      const pad = parseFloat(getComputedStyle(title).paddingLeft) || 0, scale = Math.max(190, Math.min(560, width * 0.449)) / 560 * 1247;
      const wide = image ? figure.w * scale : 0, left = image ? Math.max(0, Math.min(figure.x * width, width - wide)) : 0, clear = (left + wide * 0.1 - pad) / width;
      const f = fit(name, width, image && { ...figure, room: Math.min(figure.room ?? 0.88, clear), pair: Math.min(figure.pair ?? 0.76, clear) });
      hero.style.height = `${f.height}px`;
      lines.forEach((span, i) => {
        const words = f.lines[i];
        span.hidden = !words;
        if (!words) return;
        span.textContent = words;
        span.style.cssText = `font-size:${f.size}px;left:${(pad - f.size * 0.035).toFixed(1)}px;top:${f.tops[i].toFixed(2)}px;clip-path:${above(f.tops[i], f.size, f.height)}`;
      });
      if (image) {
        image.style.width = `${wide.toFixed(1)}px`;
        image.style.left = `${left.toFixed(1)}px`;
        image.style.top = hangs ? "0" : "auto";
      }
    };
    draw();
    new ResizeObserver(draw).observe(hero);
    document.fonts?.ready.then(draw);
  }
  document.querySelectorAll("[data-hero]").forEach(stand);
})();

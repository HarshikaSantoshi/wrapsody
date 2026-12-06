import { describe, detectSource } from "/inspect.js";

const $ = (s, root = document) => root.querySelector(s);
const MAX_FILES = 12;
const MAX_UPLOAD = 3_000_000; // compressed bytes; Vercel accepts a bit over 4 MB per request
// Each source gets a story that looks like the app it came from: colors and vibe, no logos.
// Every palette entry is [background, text, soft blob].
const THEMES = {
  default: [["#8f5bff", "#ffffff", "rgba(212,255,63,.45)"], ["#d4ff3f", "#12101f", "rgba(143,91,255,.35)"], ["#ff4fa3", "#ffffff", "rgba(255,122,26,.45)"], ["#3d5cff", "#ffffff", "rgba(255,79,163,.4)"], ["#ff7a1a", "#12101f", "rgba(61,92,255,.35)"], ["#12101f", "#d4ff3f", "rgba(143,91,255,.55)"]],
  linkedin: [["#0a66c2", "#ffffff", "rgba(255,255,255,.18)"], ["#f3f2ef", "#191919", "rgba(10,102,194,.15)"], ["#004182", "#ffffff", "rgba(112,181,249,.25)"]],
  x: [["#000000", "#e7e9ea", "rgba(29,155,240,.18)"], ["#15202b", "#ffffff", "rgba(255,255,255,.08)"]],
  netflix: [["#141414", "#ffffff", "rgba(229,9,20,.35)"], ["#e50914", "#ffffff", "rgba(0,0,0,.35)"], ["#000000", "#e50914", "rgba(229,9,20,.25)"]],
  spotify: [["#1db954", "#121212", "rgba(255,255,255,.2)"], ["#121212", "#1db954", "rgba(29,185,84,.25)"], ["#ff6437", "#121212", "rgba(29,185,84,.3)"]],
  letterboxd: [["#14181c", "#ffffff", "rgba(255,128,0,.25)"], ["#2c3440", "#ffffff", "rgba(0,224,84,.2)"], ["#14181c", "#40bcf4", "rgba(64,188,244,.2)"]],
  strava: [["#fc4c02", "#ffffff", "rgba(255,255,255,.2)"], ["#ffffff", "#242428", "rgba(252,76,2,.2)"], ["#242428", "#fc4c02", "rgba(252,76,2,.25)"]],
  goodreads: [["#f4f1ea", "#382110", "rgba(56,33,16,.1)"], ["#382110", "#f4f1ea", "rgba(244,241,234,.12)"], ["#e9e5cd", "#382110", "rgba(56,33,16,.12)"]],
  kindle: [["#f2f0e6", "#1a1a1a", "rgba(0,0,0,.06)"], ["#1a1a1a", "#f2f0e6", "rgba(255,255,255,.06)"]],
  github: [["#0d1117", "#e6edf3", "rgba(57,211,83,.18)"], ["#161b22", "#39d353", "rgba(57,211,83,.15)"]],
  youtube: [["#0f0f0f", "#ffffff", "rgba(255,0,0,.28)"], ["#ff0000", "#ffffff", "rgba(0,0,0,.3)"], ["#ffffff", "#0f0f0f", "rgba(255,0,0,.15)"]],
  doordash: [["#ff3008", "#ffffff", "rgba(255,255,255,.2)"], ["#191919", "#ff3008", "rgba(255,48,8,.25)"]],
  events: [["#7b61ff", "#ffffff", "rgba(255,95,162,.55)"], ["#ff5fa2", "#0b0b16", "rgba(255,243,176,.6)"], ["#0b0b16", "#fff3b0", "rgba(123,97,255,.6)"], ["#fff3b0", "#0b0b16", "rgba(255,95,162,.5)"]],
};
let source = "default";

let lastStory = null;
let lastStats = null;
const tone = () => document.querySelector('input[name="tone"]:checked')?.value ?? "wholesome";

// ---------------------------------------------------------------------------
// reading files in the browser: only their shape is sent to the AI

async function gzipBase64(file) {
  const stream = file.stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { b64: btoa(bin), size: bytes.length };
}

// ---------------------------------------------------------------------------
// the pipeline

const post = async (path, body) => {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
};

const timers = {};
function step(name, state, note) {
  const li = document.querySelector(`[data-step="${name}"]`);
  li.className = state;
  if (state === "active") timers[name] = performance.now();
  if (state === "done" && timers[name]) li.querySelector(".step-time").textContent = note ?? `${((performance.now() - timers[name]) / 1000).toFixed(1)}s`;
}

function showWorking() {
  $("#start").hidden = true;
  $("#done").hidden = true;
  $("#working").hidden = false;
  $("#error").textContent = "";
  $("#again").hidden = true;
  $("#fixing").hidden = true;
  $("#code-box").hidden = true;
  $("#working-title").textContent = "Wrapping it up…";
  document.querySelectorAll(".steps li").forEach((li) => {
    li.className = "";
    li.querySelector(".step-time").textContent = "";
  });
  $("#working").scrollIntoView({ behavior: "smooth", block: "start" });
}

function fail(message) {
  document.querySelectorAll(".steps li.active").forEach((li) => (li.className = "failed"));
  $("#error").textContent = message;
  $("#again").hidden = false;
  $("#working-title").textContent = "That one didn't wrap.";
}

async function wrap(files) {
  if (!files.length) return;
  if (files.length > MAX_FILES) return alertStart(`Drop up to ${MAX_FILES} files at a time.`);
  showWorking();
  try {
    step("read", "active");
    const summary = { files: await Promise.all(files.map(describe)) };
    source = detectSource(summary.files);
    const uploads = await Promise.all(files.map(gzipBase64));
    const total = uploads.reduce((n, u) => n + u.size, 0);
    if (total > MAX_UPLOAD) throw new Error("That export is too big to send. Try just the most recent file, or the last year of it.");
    const payloadFiles = files.map((f, i) => ({ name: f.name, b64gz: uploads[i].b64 }));
    step("read", "done");

    step("plan", "active");
    let plan = await post("/api/plan", { summary });
    showCode(plan.code);
    step("plan", "done");

    step("run", "active");
    let run = await post("/api/run", { files: payloadFiles, code: plan.code });
    if (!run.ok) {
      // One chance to fix it: the AI sees its error and rewrites the script.
      $("#fixing").hidden = false;
      plan = await post("/api/plan", { summary, previous: { code: plan.code, error: run.error } });
      showCode(plan.code);
      run = await post("/api/run", { files: payloadFiles, code: plan.code });
      if (!run.ok) throw new Error("The analysis couldn't make sense of this file. Try another export, or one of the samples.");
    }
    step("run", "done", `${(run.ms / 1000).toFixed(1)}s in the sandbox`);

    step("story", "active");
    const story = await post("/api/story", { stats: run.stats, tone: tone(), source });
    step("story", "done");
    lastStory = story;
    lastStats = run.stats;
    lastStory.tone = tone();
    lastStory.source = source;
    updateFlip();
    $("#working-title").textContent = "Ready. Press play.";
    $("#done").hidden = false;
    setTimeout(() => play(story), 500);
  } catch (e) {
    fail(e.message);
  }
}

function showCode(code) {
  $("#code").textContent = code;
  $("#code-box").hidden = false;
}

function alertStart(message) {
  $("#start").hidden = false;
  $("#working").hidden = true;
  alert(message);
}

// ---------------------------------------------------------------------------
// inputs: drop, pick, GitHub, samples

const drop = $("#drop");
$("#file").addEventListener("change", (e) => wrap([...e.target.files]));
drop.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && $("#file").click());
for (const type of ["dragenter", "dragover"]) drop.addEventListener(type, (e) => (e.preventDefault(), drop.classList.add("over")));
for (const type of ["dragleave", "drop"]) drop.addEventListener(type, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  wrap([...e.dataTransfer.files]);
});

$("#gh").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("#gh-user").value.trim();
  if (!username) return;
  const button = e.submitter ?? $("#gh button");
  button.disabled = true;
  try {
    const { name, content } = await post("/api/github", { username });
    await wrap([new File([content], name, { type: "application/json" })]);
  } catch (err) {
    showWorking();
    fail(err.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelectorAll("[data-sample]").forEach((b) =>
  b.addEventListener("click", async () => {
    const res = await fetch(`/samples/${b.dataset.sample}`);
    const text = await res.text();
    wrap([new File([text], b.dataset.sample, { type: "text/csv" })]);
  }),
);

$("#again").addEventListener("click", restart);
$("#restart").addEventListener("click", restart);
$("#replay").addEventListener("click", () => lastStory && play(lastStory));

function updateFlip() {
  $("#flip-tone").textContent = lastStory?.tone === "roast" ? "Make it wholesome instead" : "Roast this one instead 🔥";
}

// Same facts, rewritten in the other tone: no need to rerun the analysis.
$("#flip-tone").addEventListener("click", async (e) => {
  if (!lastStats) return;
  const next = lastStory?.tone === "roast" ? "wholesome" : "roast";
  const button = e.currentTarget;
  button.disabled = true;
  button.textContent = next === "roast" ? "Sharpening the roast…" : "Softening it up…";
  try {
    const story = await post("/api/story", { stats: lastStats, tone: next, source: lastStory.source });
    lastStory = { ...story, tone: next, source: lastStory.source };
    document.querySelector(`input[name="tone"][value="${next}"]`).checked = true;
    play(lastStory);
  } catch (err) {
    alert(err.message);
  } finally {
    button.disabled = false;
    updateFlip();
  }
});

function restart() {
  $("#working").hidden = true;
  $("#done").hidden = true;
  $("#start").hidden = false;
  $("#file").value = "";
  scrollTo({ top: 0, behavior: "smooth" });
}

// ---------------------------------------------------------------------------
// the story player

let index = 0;
let slides = [];
let timer;

function play(story) {
  slides = story.slides;
  $("#story").dataset.theme = story.source ?? "default";
  index = 0;
  $("#bars").innerHTML = slides.map(() => "<span><i></i></span>").join("");
  $("#story").hidden = false;
  document.body.style.overflow = "hidden";
  show();
}

function stop() {
  clearTimeout(timer);
  $("#story").hidden = true;
  document.body.style.overflow = "";
}

function show() {
  clearTimeout(timer);
  const s = slides[index];
  const palette = THEMES[$("#story").dataset.theme] ?? THEMES.default;
  const [bg, fg, blob] = palette[index % palette.length];
  const story = $("#story");
  story.style.setProperty("--bg", bg);
  story.style.setProperty("--fg", fg);
  story.style.setProperty("--blob", blob);
  [...$("#bars").children].forEach((b, i) => (b.className = i < index ? "past" : i === index ? "now" : ""));
  const last = index === slides.length - 1;
  const duration = last ? 0 : s.kind === "list" || s.kind === "bars" ? 7000 : 5200;
  $("#bars").style.setProperty("--dur", `${duration}ms`);
  $("#slide").replaceChildren(frame(render(s, index)));
  if (!last) timer = setTimeout(next, duration);
}

function next() {
  if (index < slides.length - 1) {
    index++;
    show();
  }
}

function prev() {
  if (index > 0) {
    index--;
    show();
  }
}

$(".tap.next").addEventListener("click", next);
$(".tap.prev").addEventListener("click", prev);
$("#close").addEventListener("click", stop);
addEventListener("keydown", (e) => {
  if ($("#story").hidden) return;
  if (e.key === "ArrowRight" || e.key === " ") next();
  if (e.key === "ArrowLeft") prev();
  if (e.key === "Escape") stop();
});

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

function render(s, i) {
  const frag = document.createDocumentFragment();
  const track = el("p", "track", s.kind === "intro" ? "Now playing" : s.kind === "outro" ? "Final track" : `Track ${String(i).padStart(2, "0")}${s.eyebrow ? ` · ${s.eyebrow}` : ""}`);
  frag.append(track);
  if (s.kind === "intro") {
    frag.append(el("h3", "", s.title), el("p", "caption", s.subtitle || "Tap to start."));
  } else if (s.kind === "number") {
    const big = el("p", `big${String(s.value).length > 6 ? " long" : ""}`, s.value);
    countUp(big, s.value);
    frag.append(big, el("p", "label", s.label));
    if (s.caption) frag.append(el("p", "caption", s.caption));
  } else if (s.kind === "list") {
    frag.append(el("h3", "", s.title));
    const ol = el("ol");
    s.items.forEach((it, k) => {
      const li = el("li");
      li.style.animationDelay = `${0.25 + k * 0.12}s`;
      li.append(el("span", "", it.name), el("span", "", String(it.value ?? "")));
      ol.append(li);
    });
    frag.append(ol);
  } else if (s.kind === "bars") {
    frag.append(el("h3", "", s.title));
    const chart = el("div", "chart");
    const max = Math.max(1, ...s.items.map((it) => Number(it.value) || 0));
    if ($("#story").dataset.theme === "github") {
      // Contribution squares: darker green means busier.
      chart.className = "chart squares";
      s.items.forEach((it) => {
        const col = el("div");
        const level = Math.round(((Number(it.value) || 0) / max) * 4);
        for (let r = 0; r < 5; r++) {
          const sq = el("i");
          // stack from the bottom: the busier the month, the taller the column
          sq.dataset.on = String(r >= 5 - (level + 1) && (Number(it.value) || 0) > 0 ? Math.max(1, level) : 0);
          col.append(sq);
        }
        col.append(el("span", "", it.label));
        chart.append(col);
      });
      frag.append(chart);
      if (i === slides.length - 1) frag.append(actionsRow());
      return frag;
    }
    s.items.forEach((it, k) => {
      const col = el("div");
      const bar = el("b");
      bar.style.height = `${Math.max(3, ((Number(it.value) || 0) / max) * 100)}%`;
      bar.style.animationDelay = `${0.2 + k * 0.05}s`;
      col.append(bar, el("span", "", it.label));
      chart.append(col);
    });
    frag.append(chart);
  } else if (s.kind === "eras") {
    frag.append(el("h3", "", s.title));
    const list = el("div", "eras");
    s.items.forEach((it, k) => {
      const card = el("div", "era");
      card.style.animationDelay = `${0.25 + k * 0.18}s`;
      card.append(el("span", "era-when", it.label), el("span", "era-name", it.name));
      list.append(card);
    });
    frag.append(list);
  } else if (s.kind === "clock") {
    frag.append(clockFace(s.hour), el("p", "big long", s.value), el("p", "label", s.label));
    if (s.caption) frag.append(el("p", "caption", s.caption));
  } else if (s.kind === "persona") {
    frag.append(el("h3", "", s.title));
    if (s.caption) frag.append(el("p", "caption", s.caption));
  } else {
    frag.append(el("h3", "", s.title));
    if (s.caption) frag.append(el("p", "caption", s.caption));
  }
  if (i === slides.length - 1) frag.append(actionsRow());
  return frag;
}

function actionsRow() {
  const actions = el("div", "actions");
  const save = el("button", "btn", "Save my card");
  save.type = "button";
  save.addEventListener("click", saveCard);
  const again = el("button", "btn ghost", "Play again");
  again.type = "button";
  again.addEventListener("click", () => ((index = 0), show()));
  actions.append(save, again);
  return actions;
}

/** Some themes frame each slide: a post for LinkedIn and X, a receipt for DoorDash. */
function frame(content) {
  const theme = $("#story").dataset.theme;
  if (!["linkedin", "x", "doordash"].includes(theme)) return content;
  const card = el("div", `frame frame-${theme}`);
  if (theme === "linkedin") {
    const head = el("div", "post-head");
    head.append(el("span", "avatar"), el("span", "", "You · 1st"), el("span", "dim", " · Promoted"));
    card.append(head, content, el("div", "post-foot", "👍 💡 👏  Like · Comment · Repost"));
  } else if (theme === "x") {
    const head = el("div", "post-head");
    head.append(el("span", "avatar"), el("strong", "", "You"), el("span", "dim", " @you · 2026"));
    card.append(head, content, el("div", "post-foot", "💬 128   🔁 2.4K   ♡ 19K   📊 1M"));
  } else {
    card.append(el("div", "receipt-head", "ORDER #2026 · DELIVERED"), content, el("div", "receipt-foot", "Thanks for ordering. See you at 1 a.m."));
  }
  return card;
}

function clockFace(hour) {
  const face = el("div", "clock");
  for (let h = 0; h < 12; h++) {
    const tick = el("i");
    tick.style.transform = `rotate(${h * 30}deg)`;
    face.append(tick);
  }
  const hand = el("b");
  const angle = ((hour ?? 3) % 12) * 30;
  hand.style.setProperty("--angle", `${angle}deg`);
  face.append(hand, el("span", "moon", (hour ?? 3) < 6 || (hour ?? 3) >= 21 ? "☾" : "☀"));
  return face;
}

function countUp(node, value) {
  const m = String(value).match(/^([\d,.]+)(.*)$/);
  if (!m || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(target) || target < 10) return;
  const decimals = (m[1].split(".")[1] ?? "").length;
  const start = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - start) / 1100);
    const v = target * (1 - Math.pow(1 - k, 3));
    node.textContent = `${v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${m[2]}`;
    if (k < 1) requestAnimationFrame(tick);
    else node.textContent = String(value);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// a shareable card, drawn on a canvas

async function saveCard() {
  const story = lastStory;
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext("2d");
  const pal = THEMES[story.source] ?? THEMES.default;
  const grad = g.createLinearGradient(0, 0, 1080, 1350);
  grad.addColorStop(0, pal[0][0]);
  grad.addColorStop(0.6, (pal[2] ?? pal[1])[0]);
  grad.addColorStop(1, pal[1][0]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1080, 1350);
  // a record, top right
  for (let r = 260, k = 0; r > 60; r -= 12, k++) {
    g.beginPath();
    g.arc(900, 220, r, 0, Math.PI * 2);
    g.fillStyle = k % 2 ? "#241d45" : "#15112b";
    g.fill();
  }
  g.beginPath();
  g.arc(900, 220, 70, 0, Math.PI * 2);
  g.fillStyle = "#d4ff3f";
  g.fill();
  await document.fonts.ready;
  const ink = pal[0][1];
  g.fillStyle = ink;
  g.font = "800 64px Syne, system-ui, sans-serif";
  g.fillText("WRAPSODY", 80, 140);
  g.font = "800 92px Syne, system-ui, sans-serif";
  wrapText(g, story.share.headline || story.title, 80, 620, 920, 100);
  g.font = "600 46px system-ui, sans-serif";
  let y = 900;
  for (const fact of story.share.facts.slice(0, 3)) {
    g.fillStyle = pal[1][0] === pal[0][0] ? "#d4ff3f" : pal[1][0];
    g.fillRect(80, y - 34, 14, 40);
    g.fillStyle = ink;
    g.fillText(fact, 120, y);
    y += 90;
  }
  g.font = "600 34px system-ui, sans-serif";
  g.globalAlpha = 0.85;
  g.fillStyle = ink;
  g.fillText(location.host, 80, 1270);
  g.globalAlpha = 1;
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const file = new File([blob], "my-wrapsody.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file], title: "My Wrapsody" }).catch(() => {});
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "my-wrapsody.png";
    a.click();
  }
}

function wrapText(g, text, x, y, width, lineHeight) {
  const words = String(text).split(" ");
  let line = "";
  const lines = [];
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (g.measureText(test).width > width && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  lines.push(line);
  lines.slice(0, 3).forEach((l, i) => g.fillText(l, x, y + i * lineHeight - (lines.length - 1) * lineHeight * 0.5));
}

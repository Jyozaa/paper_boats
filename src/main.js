import "./styles.css";
import { Soundscape } from "./audio.js";
import { isSample, readLetter, remote, sampleBoats, storage } from "./data.ts";
import { fillIcons, icon } from "./icons.js";
import { MESSAGE_LIMIT, NOTE_LIMIT } from "./limits.js";
import { backdrop, PLAIN_PAPER, SHEET_RATIO } from "./render/paper.js";
import { Ocean } from "./render/ocean.js";
import { connectOceanInput, MAX_ZOOM, MIN_ZOOM } from "./render/camera.js";

const $ = (selector, root = document) => root.querySelector(selector);
const experience = $("#experience");
const dialog = $("#dialog");
const animation = $("#animation-ui");
const releaseButton = $("#release");
const unfoldButton = $("#unfold");
const skipButton = $("#skip");
const foldStatus = $("#fold-status");
const statusText = $("#ocean-status");
const announcer = $("#announcer");
const demoSetting = new URL(location.href).searchParams.get("demo");
let demo = demoSetting === "1" || (demoSetting !== "0" && import.meta.env.DEV);
let local = storage(demo ? "sample" : "shared");
let stage = "ocean";
let sourceBoat;
let activeLetter;
let letterOrigin;
let annotations = false;
let accepting;
let pendingDraft;
let pickupRequest;
let refreshing;
let statusTimer;
let environment = storage("settings").get("environment", "cycle");
let lastFocus = null;
const discovered = new Set();
const unavailable = new Set();
let pool = [];
let busyAction = false;
let sheetBounds;
let swayAngle = 0;
let swayClock = 0;
let activePointer = false;
let foldingFromRest = false;
dialog.style.setProperty("--sheet-ratio", SHEET_RATIO);
const zoomIn = $("#zoom-in"),
  zoomOut = $("#zoom-out"),
  zoomReset = $("#zoom-reset");

fillIcons(experience);

const audio = new Soundscape(syncSound);
const ocean = new Ocean($("#scene"), $("#boats"), {
  open: openBoat,
  sheet: getSheetPose,
  layout() {
    sheetBounds = undefined;
  },
  sway: swayLetter,
  zoom: showZoom,
  motion(restricted) {
    if (restricted) setSway(0);
    skipButton.hidden =
      restricted || !["folding", "opening", "returning"].includes(stage);
  },
  choose(candidates) {
    const fresh = candidates.filter((boat) => !discovered.has(boat.id));
    const choices = fresh.length > 0 ? fresh : candidates;
    return choices[Math.floor(Math.random() * choices.length)];
  },
  crease(label, type) {
    audio.play("crease");
    if (type === "fold") foldStatus.textContent = label;
  },
});
ocean.environment(environment);
syncSound();
showZoom(1);

function syncSound() {
  const button = $("#sound");
  const active = audio.settings.master;
  button.innerHTML = icon(active ? "sound" : "mute");
  button.setAttribute("aria-label", active ? "Mute sound" : "Turn sound on");
  button.setAttribute("aria-pressed", String(active));
}

function announce(text) {
  announcer.textContent = text;
}

function status(message, temporary = false) {
  clearTimeout(statusTimer);
  statusText.textContent = message;
  statusTimer = undefined;
  if (temporary)
    statusTimer = setTimeout(() => {
      statusTimer = undefined;
      statusText.textContent =
        !demo && pool.length === 0 ? "No letters are passing just now." : "";
    }, 7500);
}

function reflectMode() {
  const mode = $("#mode");
  mode.hidden = !demo;
  mode.textContent = demo ? "Sample ocean" : "";
  $("#write").setAttribute(
    "aria-disabled",
    String(!demo && accepting === false),
  );
}

async function refresh(reset = false) {
  if (refreshing) return refreshing;
  const task = async () => {
    reflectMode();
    if (demo) {
      pool = sampleBoats.filter((letter) => !unavailable.has(letter.id));
      ocean.setPool(pool, reset);
      if (!statusTimer) status("");
      return;
    }
    try {
      const {
        boats,
        accepting: open,
        annotations: notes,
      } = await remote.boats(discovered);
      accepting = open;
      annotations = notes;
      reflectMode();
      const existing = reset
        ? []
        : ocean.boats.filter(
            (boat) => !boat.personal && discovered.has(boat.id),
          );
      pool = [
        ...new Map(
          [...boats, ...existing]
            .filter((letter) => !unavailable.has(letter.id))
            .map((boat) => [boat.id, boat]),
        ).values(),
      ];
      ocean.setPool(pool, reset);
      if (!statusTimer)
        status(
          boats.length || existing.length
            ? ""
            : "No letters are passing just now.",
        );
    } catch {
      status("The shared ocean is out of reach. Try again shortly.");
    }
  };
  refreshing = task();
  try {
    await refreshing;
  } finally {
    refreshing = null;
  }
}

function setStage(next) {
  stage = next;
  const busy = ![
    "ocean",
    "fetching",
    "compose",
    "reading",
    "about",
    "collection",
    "report",
    "note",
  ].includes(next);
  experience.classList.toggle("busy", busy);
  animation.hidden = !busy;
  releaseButton.hidden = next !== "ready";
  unfoldButton.hidden = next !== "ready";
  skipButton.hidden =
    !["folding", "opening", "returning"].includes(next) ||
    ocean.reduced.matches;
  if (!busy) foldStatus.textContent = "";
}

function closeSheet() {
  if (dialog.open) dialog.close();
  activePointer = false;
  foldingFromRest = false;
  setSway(0);
}

function prepareLetter() {
  dialog.dataset.surface = "letter";
  sheetBounds = undefined;
  swayClock = 0;
  setSway(0);
}

function getSheetPose() {
  if (!sheetBounds) {
    const rect = dialog.getBoundingClientRect();
    const styles = getComputedStyle(dialog);
    sheetBounds = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      width: parseFloat(styles.width),
      height: parseFloat(styles.height),
      angle: 0,
    };
  }
  return sheetBounds;
}

function setSway(angle) {
  swayAngle = angle;
  dialog.style.rotate = angle ? `${angle}rad` : "";
}

function swayLetter(dt, restricted) {
  if (
    stage !== "reading" ||
    restricted ||
    !dialog.open ||
    activePointer ||
    foldingFromRest
  )
    return;
  const focused = document.activeElement;
  const selection = document.getSelection();
  if (
    (dialog.contains(focused) && focused.id !== "dialog-title") ||
    (dialog.querySelector("button:hover") &&
      matchMedia("(pointer:fine)").matches) ||
    (selection &&
      !selection.isCollapsed &&
      dialog.contains(selection.anchorNode))
  )
    return;
  swayClock += dt;
  setSway(
    Math.sin((swayClock * Math.PI * 2) / 7.8) *
      0.0082 *
      Math.min(1, swayClock / 0.7),
  );
}

// The actual typeset ink can recede without drawing a separately wrapped copy.
async function foldFromSheet() {
  const angle = swayAngle;
  foldingFromRest = true;
  dialog.querySelector(".letter-sheet").inert = true;
  if (!ocean.reduced.matches) {
    const contents = dialog.querySelectorAll(
      ".sheet-top, .letter-content, .notice, .sheet-actions, form",
    );
    const visible = Array.from(contents).filter(
      (node) => !node.parentElement.closest("form"),
    );
    await Promise.all(
      visible.map(
        (node) =>
          node.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 105,
            easing: "ease-out",
            fill: "forwards",
          }).finished,
      ),
    );
  }
  closeSheet();
  return angle;
}

function updateVisibleSheetArea() {
  const viewport = window.visualViewport;
  const compact =
    viewport &&
    Math.abs(viewport.scale - 1) < 0.01 &&
    viewport.height < innerHeight - 6;
  if (compact) {
    dialog.style.setProperty("--letter-visible-height", viewport.height + "px");
    dialog.style.setProperty(
      "--letter-centre",
      viewport.offsetTop + viewport.height / 2 + "px",
    );
  } else {
    dialog.style.removeProperty("--letter-visible-height");
    dialog.style.removeProperty("--letter-centre");
  }
  sheetBounds = undefined;
}
window.visualViewport?.addEventListener("resize", updateVisibleSheetArea);
window.visualViewport?.addEventListener("scroll", updateVisibleSheetArea);
function shell(title, content, letter = false) {
  const wasOpen = dialog.open;
  if (
    !wasOpen &&
    ["compose", "about", "collection"].includes(stage) &&
    !experience.classList.contains("busy")
  ) {
    const current = document.activeElement;
    if (
      current &&
      current !== document.body &&
      !$("#animation-ui").contains(current)
    )
      lastFocus = current;
  }
  if (letter) prepareLetter();
  else {
    dialog.dataset.surface = "utility";
    setSway(0);
  }
  dialog.innerHTML = `
    <section class="sheet ${letter ? "letter-sheet" : "utility-sheet"}"${letter ? ` data-paper="${PLAIN_PAPER}"` : ""}>
      ${letter ? '<canvas class="paper-grain" aria-hidden="true"></canvas>' : ""}
      <header class="sheet-top ${stage === "reading" ? "reader-header" : ""}">
        <h2 id="dialog-title" tabindex="-1"${stage === "reading" ? ' class="sr-only"' : ""}></h2>
        <button type="button" class="sheet-close" aria-label="${letter ? "Close paper" : "Close panel"}" data-icon="close"></button>
      </header>
      ${content}
    </section>`;
  $("#dialog-title", dialog).textContent = title;
  if (letter) backdrop($(".paper-grain", dialog));
  fillIcons(dialog);
  $(".sheet-close", dialog).onclick = closeCurrent;
  if (!wasOpen) dialog.showModal();
  $("#dialog-title", dialog).focus({ preventScroll: true });
}

function showZoom(scale) {
  zoomReset.textContent = Math.round(scale * 100) + "%";
  zoomIn.setAttribute("aria-disabled", String(scale >= MAX_ZOOM));
  zoomOut.setAttribute("aria-disabled", String(scale <= MIN_ZOOM));
}

function changeZoom(change) {
  if (stage !== "ocean") return;
  ocean.zoom(
    change === 0
      ? undefined
      : Math.round((ocean.camera.scale + change) * 100) / 100,
  );
}

function restoreFocus() {
  if (
    lastFocus instanceof HTMLElement &&
    lastFocus.isConnected &&
    !lastFocus.hidden &&
    lastFocus.tabIndex >= 0 &&
    lastFocus !== document.body
  ) {
    lastFocus.focus({ preventScroll: true });
  } else $("#write").focus({ preventScroll: true });
}

function closeCurrent() {
  if (busyAction || foldingFromRest) return;
  if (stage === "reading" && letterOrigin === "water") return returnBoat();
  if (stage === "report" || stage === "note")
    return reading(activeLetter, letterOrigin);
  if (stage === "reading" && letterOrigin === "saved") return keptLetters();
  closeSheet();
  setStage("ocean");
  restoreFocus();
}

dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeCurrent();
});

$("#write").addEventListener("click", () => showCompose());
$("#quiet").addEventListener("click", () => toggleQuiet());
$("#sound").addEventListener(
  "click",
  () => void audio.set("master", !audio.settings.master),
);
$("#collection").addEventListener("click", () => void keptLetters());
$("#about").addEventListener("click", showAbout);
$("#mode").addEventListener("click", showAbout);
connectOceanInput(experience, ocean, {
  enabled: () => stage === "ocean",
  ripple(x, y) {
    const world = ocean.camera.unproject(x, y);
    ocean.ripple(world.x, world.y);
    audio.play("ripple");
  },
});
zoomIn.onclick = () => changeZoom(0.2);
zoomOut.onclick = () => changeZoom(-0.2);
zoomReset.onclick = () => changeZoom(0);
dialog.addEventListener("pointerdown", () => {
  activePointer = true;
});
window.addEventListener("pointerup", () => {
  activePointer = false;
});
window.addEventListener("pointercancel", () => {
  activePointer = false;
});
experience.addEventListener("pointerdown", () => void audio.unlock(), {
  passive: true,
});
document.addEventListener("keydown", (event) => {
  if (!dialog.open) void audio.unlock();
  if (event.key === "Escape" && stage === "fetching") cancelPickup(true);
  else if (event.key === "Escape" && stage === "ready") void showCompose(true);
  else if (event.key === "Escape" && experience.classList.contains("quiet"))
    toggleQuiet(false);
});
skipButton.addEventListener("click", () => ocean.finish());
releaseButton.addEventListener("click", () => void setAfloat());
unfoldButton.addEventListener("click", () => void showCompose(true));

function toggleQuiet(force) {
  cancelPickup();
  const turnedOn = force ?? !experience.classList.contains("quiet");
  experience.classList.toggle("quiet", turnedOn);
  const button = $("#quiet");
  button.innerHTML = icon(turnedOn ? "restore" : "quiet");
  button.setAttribute("aria-pressed", String(turnedOn));
  const label = turnedOn ? "Restore ocean controls" : "Enter quiet mode";
  button.setAttribute("aria-label", label);
  button.title = label;
  announce(
    turnedOn
      ? "Quiet mode. Use Escape or Restore ocean controls to leave."
      : "Ocean controls restored.",
  );
}

async function showCompose(fromBoat = false) {
  cancelPickup();
  if (!demo && accepting === false && !fromBoat) {
    status("New letters are paused for now.", true);
    return;
  }
  const stored = local.get("draft", { body: "", paper: "ivory" });
  const draft = {
    body:
      typeof stored.body === "string"
        ? stored.body.slice(0, MESSAGE_LIMIT)
        : "",
    paper: PLAIN_PAPER,
    nonce: stored.paper === PLAIN_PAPER ? stored.nonce : undefined,
  };
  if (fromBoat && pendingDraft) {
    setStage("opening");
    foldStatus.textContent = "Opening your letter";
    if (!skipButton.hidden) skipButton.focus();
    prepareLetter();
    await ocean.animate("unfold");
  } else audio.play("paper");
  setStage("compose");
  shell(
    "A letter to the ocean",
    `
    <form id="compose-form">
      <label class="sr-only" for="letter-text">Your letter</label>
      <textarea id="letter-text" class="letter-input" maxlength="${MESSAGE_LIMIT}" placeholder="Dear stranger," spellcheck="true" aria-describedby="letter-count"></textarea>
      <span class="count" id="letter-count"></span>
      <p class="notice" id="compose-error" role="alert"></p>
      <div class="sheet-actions">
        <button class="text-button" type="button" id="close-draft">Close and keep draft</button>
        <button class="paper-action" type="submit">Fold letter <span data-icon="arrow"></span></button>
      </div>
    </form>`,
    true,
  );
  ocean.clearForeground();
  const field = $("#letter-text", dialog);
  const count = $("#letter-count", dialog);
  const error = $("#compose-error", dialog);
  field.value = draft.body;
  count.textContent = `${draft.body.length} / ${MESSAGE_LIMIT}`;
  field.addEventListener("input", () => {
    draft.body = field.value;
    draft.nonce = undefined;
    count.textContent = `${draft.body.length} / ${MESSAGE_LIMIT}`;
    error.textContent = "";
    local.set("draft", draft);
  });
  $("#close-draft", dialog).onclick = closeCurrent;
  $("#compose-form", dialog).onsubmit = async (event) => {
    event.preventDefault();
    if (foldingFromRest) return;
    if (!draft.body.trim()) {
      error.textContent = "Write something on the paper first.";
      field.focus();
      return;
    }
    draft.nonce ||= crypto.randomUUID();
    local.set("draft", draft);
    pendingDraft = { ...draft, body: draft.body.trim(), created: Date.now() };
    const startAngle = await foldFromSheet();
    setStage("folding");
    if (!skipButton.hidden) skipButton.focus();
    await ocean.animate("fold", { startAngle });
    setStage("ready");
    foldStatus.textContent = "Your boat is ready.";
    releaseButton.focus();
  };
}

async function setAfloat() {
  if (stage !== "ready" || busyAction) return;
  busyAction = true;
  releaseButton.disabled = true;
  unfoldButton.disabled = true;
  foldStatus.textContent = demo
    ? "Setting your sample boat afloat"
    : "Sending your letter for review";
  let id = `local-${pendingDraft.nonce}`;
  let state = "sample";
  try {
    if (!demo) {
      const response = await remote.release({
        body: pendingDraft.body,
        paper: pendingDraft.paper,
        nonce: pendingDraft.nonce,
      });
      id = response.id;
      state = response.status;
    }
    if (state === "rejected") {
      foldStatus.textContent =
        "This letter was declined. Unfold it to make changes.";
      return;
    }
    const letter = { ...pendingDraft, id };
    setStage("placing");
    foldStatus.textContent = "";
    await land(letter, true);
    local.set("draft", null);
    pendingDraft = null;
    setStage("ocean");
    $("#write").focus({ preventScroll: true });
    if (demo) status("Your sample boat is afloat on this screen.", true);
    else if (state === "pending")
      status("Your letter is awaiting review before others can find it.", true);
    else status("Your boat is afloat.", true);
  } catch (error) {
    foldStatus.textContent = error.message;
  } finally {
    busyAction = false;
    releaseButton.disabled = false;
    unfoldButton.disabled = false;
    if (stage === "ready") releaseButton.focus();
  }
}

async function land(letter, personal = false) {
  const factor = personal ? 1.06 : (sourceBoat?.factor ?? 1);
  const heading = sourceBoat?.rendered?.angle ?? -0.038;
  let atWidth, atHeight, point;
  function landing() {
    if (atWidth === ocean.width && atHeight === ocean.height) return point;
    atWidth = ocean.width;
    atHeight = ocean.height;
    const size = ocean.boatSize(factor) * ocean.camera.scale;
    const spacing = [
      [0.5, 0.61],
      [0.67, 0.6],
      [0.34, 0.62],
      [0.72, 0.33],
      [0.28, 0.33],
      [0.5, 0.72],
      [0.5, 0.26],
    ];
    const clearance = ({ x, y }) =>
      ocean.boats.reduce((nearest, boat) => {
        const pos = ocean.camera.project(boat.x, boat.y);
        return Math.min(
          nearest,
          Math.hypot(x - pos.x, (y - pos.y) * 1.85) -
            (size + boat.size * ocean.camera.scale) * 0.53,
        );
      }, Infinity);
    const positions = spacing.map(([x, y]) => ({
      x: x * atWidth,
      y: y * atHeight,
    }));
    point =
      positions.find((p) => clearance(p) > 0) ||
      positions.sort((a, b) => clearance(b) - clearance(a))[0];
    return point;
  }
  const spot = await ocean.animate("place", { landing, factor, heading });
  ocean.add(letter, spot.x, spot.y, factor, {
    personal,
    heading: spot.heading,
    landedPose: spot.rendered,
    kick: 0.59,
  });
  ocean.ripple(spot.x, spot.y, 1.13, false);
  ocean.clearForeground();
  ocean.paint();
  audio.play("place");
}

function cancelPickup(refocus = false) {
  if (stage !== "fetching" || !pickupRequest) return;
  clearTimeout(pickupRequest.waiting);
  pickupRequest.controller.abort();
  pickupRequest = null;
  ocean.reserved = null;
  sourceBoat = null;
  if (statusText.textContent === "Opening the letter…") status("");
  setStage("ocean");
  if (refocus) restoreFocus();
}

async function openBoat(boat) {
  if (stage !== "ocean") return;
  lastFocus = boat.button;
  sourceBoat = boat;
  ocean.reserved = boat;
  setStage("fetching");
  const controller = new AbortController();
  const waiting = setTimeout(() => {
    status("Opening the letter…");
    announce("Opening the letter.");
  }, 350);
  pickupRequest = { controller, waiting };
  try {
    const letter = await readLetter(boat.id, demo, controller.signal);
    if (controller.signal.aborted) return;
    clearTimeout(waiting);
    if (statusText.textContent === "Opening the letter…") status("");
    discovered.add(letter.id);
    while (discovered.size > 36)
      discovered.delete(discovered.values().next().value);
    prepareLetter();
    setStage("lifting");
    foldStatus.textContent = "Lifting the boat";
    audio.play("pickup");
    await ocean.animate("pickup", { boat });
    setStage("opening");
    foldStatus.textContent = "Unfolding the letter";
    if (!skipButton.hidden) skipButton.focus();
    await ocean.animate("unfold");
    reading(letter, "water");
    ocean.clearForeground();
  } catch (error) {
    if (controller.signal.aborted) return;
    setStage("ocean");
    if (error.status === 404) {
      unavailable.add(boat.id);
      ocean.remove(boat);
      pool = pool.filter((entry) => entry.id !== boat.id);
      ocean.setPool(pool);
    }
    sourceBoat = null;
    status(error.message, true);
    restoreFocus();
  } finally {
    if (pickupRequest?.controller === controller) {
      ocean.reserved = null;
      pickupRequest = null;
    }
    clearTimeout(waiting);
  }
}

function approximateAge(created) {
  const days = Math.floor((Date.now() - created) / 86400000);
  if (days < 1) return "Afloat since today";
  if (days < 7) return "Afloat for a few days";
  if (days < 31) return "Afloat for a few weeks";
  return "Afloat for over a month";
}

function reading(letter, origin) {
  activeLetter = letter;
  letterOrigin = origin;
  setStage("reading");
  const saved = local.get("kept", []).includes(letter.id);
  shell(
    letter.sample ? "Sample letter" : "A letter from the ocean",
    `
    <div class="letter-content" tabindex="0" aria-label="Letter text">
      <p class="sheet-note" id="letter-age"></p>
      <article class="letter-body" id="letter-body"></article>
      <section id="letter-notes" class="letter-notes" aria-label="Travelling notes" hidden></section>
    </div>
    <p class="notice" id="reading-status" role="status"></p>
    <div class="sheet-actions">
      <button class="text-button" id="keep" type="button">${saved ? "Remove copy" : "Keep a copy"}</button>
      ${letter.sample ? "" : '<button class="text-button" id="report" type="button">Report</button>'}
      ${annotations && !letter.sample ? '<button class="text-button" id="add-note" type="button">Leave a note</button>' : ""}
      <button class="paper-action" id="return" type="button">${origin === "water" ? "Return to water" : "Back to letters"}<span data-icon="arrow"></span></button>
    </div>`,
    true,
  );
  $("#letter-age", dialog).textContent = letter.sample
    ? "From the sample ocean"
    : approximateAge(letter.created);
  $("#letter-body", dialog).textContent = letter.body;
  if (letter.notes?.length) {
    const notes = $("#letter-notes", dialog);
    notes.hidden = false;
    for (const message of letter.notes) {
      const item = document.createElement("p");
      item.textContent = message;
      notes.append(item);
    }
  }
  $("#keep", dialog).onclick = (event) => {
    const copies = local.get("kept", []);
    if (copies.includes(letter.id)) {
      local.set(
        "kept",
        copies.filter((id) => id !== letter.id),
      );
      event.target.textContent = "Keep a copy";
      $("#reading-status", dialog).textContent = "Copy removed.";
    } else {
      if (copies.length >= 30) {
        $("#reading-status", dialog).textContent =
          "Your collection is full. Remove a letter to make room.";
        return;
      }
      local.set("kept", [letter.id, ...copies]);
      event.target.textContent = "Remove copy";
      $("#reading-status", dialog).textContent = "Kept on this device.";
    }
  };
  const report = $("#report", dialog);
  if (report) report.onclick = () => reportLetter(letter, origin);
  const note = $("#add-note", dialog);
  if (note) note.onclick = () => addNote(letter, origin);
  $("#return", dialog).onclick = origin === "water" ? returnBoat : keptLetters;
}

async function returnBoat() {
  const letter = activeLetter;
  if (!letter || stage !== "reading" || busyAction || foldingFromRest) return;
  const startAngle = await foldFromSheet();
  setStage("returning");
  foldStatus.textContent = "Refolding the letter";
  if (!skipButton.hidden) skipButton.focus();
  await ocean.animate("fold", { startAngle });
  setStage("placing");
  foldStatus.textContent = "";
  if (!demo) {
    try {
      await remote.read(letter.id);
    } catch (error) {
      if (error.status === 404) {
        unavailable.add(letter.id);
        ocean.clearForeground();
        setStage("ocean");
        pool = pool.filter((boat) => boat.id !== letter.id);
        ocean.setPool(pool);
        status(error.message, true);
        restoreFocus();
        return;
      }
    }
  }
  await land(letter);
  const returned = ocean.boats.find((boat) => boat.id === letter.id);
  setStage("ocean");
  (returned?.button || $("#write")).focus({ preventScroll: true });
  activeLetter = null;
  sourceBoat = null;
}

function reportLetter(letter, origin) {
  setStage("report");
  shell(
    "Report this letter",
    `
    <form id="report-form">
      <label for="reason" class="sheet-note">Why should a moderator look at this letter?</label>
      <select id="reason" class="report-options">
        <option value="harm">Harassment, exploitation, or threats</option>
        <option value="privacy">Personal information</option>
        <option value="spam">Spam or links</option>
        <option value="other">Another guideline</option>
      </select>
      <p class="notice" id="report-error" role="status"></p>
      <div class="sheet-actions"><button id="back-letter" class="text-button" type="button">Back to letter</button><button class="paper-action" type="submit">Send report</button></div>
    </form>`,
  );
  $("#back-letter", dialog).onclick = () => reading(letter, origin);
  $("#report-form", dialog).onsubmit = async (event) => {
    event.preventDefault();
    if (busyAction) return;
    busyAction = true;
    const reason = $("#reason", dialog).value;
    const submit = $('button[type="submit"]', dialog);
    submit.disabled = true;
    try {
      await remote.report(letter.id, reason);
      if (stage === "report") {
        reading(letter, origin);
        $("#reading-status", dialog).textContent = "Report sent for review.";
      }
    } catch (error) {
      if (stage === "report")
        $("#report-error", dialog).textContent = error.message;
    } finally {
      busyAction = false;
      submit.disabled = false;
    }
  };
}

function addNote(letter, origin) {
  setStage("note");
  shell(
    "A travelling note",
    `
    <form id="note-form">
      <p class="sheet-note">A short thought for the next reader. Notes go through review.</p>
      <label class="sr-only" for="note-body">Your travelling note</label>
      <textarea id="note-body" maxlength="${NOTE_LIMIT}" class="letter-input" required></textarea>
      <p class="notice" id="note-error" role="status"></p>
      <div class="sheet-actions"><button id="back-letter" class="text-button" type="button">Back to letter</button><button class="paper-action" type="submit">Send for review</button></div>
    </form>`,
  );
  $("#back-letter", dialog).onclick = () => reading(letter, origin);
  $("#note-form", dialog).onsubmit = async (event) => {
    event.preventDefault();
    if (busyAction) return;
    busyAction = true;
    const submit = $('button[type="submit"]', dialog);
    submit.disabled = true;
    try {
      await remote.note(letter.id, $("#note-body", dialog).value);
      if (stage === "note") {
        reading(letter, origin);
        $("#reading-status", dialog).textContent =
          "Your note is awaiting review.";
      }
    } catch (error) {
      if (stage === "note")
        $("#note-error", dialog).textContent = error.message;
    } finally {
      busyAction = false;
      submit.disabled = false;
    }
  };
}

async function keptLetters() {
  cancelPickup();
  setStage("collection");
  shell(
    "Kept letters",
    `
    <p class="sheet-note">Copies for this browser.</p>
    <div class="list" id="kept-list" aria-busy="true"></div>
    <p class="notice" id="kept-status" role="status">Looking for your letters.</p>
    <div class="sheet-actions">
      <button class="text-button" type="button" id="show-mine" ${demo ? "hidden" : ""}>My releases</button>
      <button class="paper-action" type="button" id="close-kept">Back to the ocean</button>
    </div>`,
  );
  $("#close-kept", dialog).onclick = closeCurrent;
  $("#show-mine", dialog).onclick = () => void myReleases();
  const list = $("#kept-list", dialog);
  const feedback = $("#kept-status", dialog);
  const ids = local
    .get("kept", [])
    .filter((id) => typeof id === "string" && isSample(id) === demo);
  let letters = [];
  let offline = false;
  try {
    if (ids.length) {
      if (demo)
        letters = sampleBoats.filter((letter) => ids.includes(letter.id));
      else ({ letters } = await remote.kept(ids));
    }
  } catch {
    offline = true;
  }
  if (!dialog.contains(list)) return;
  const available = new Map(letters.map((letter) => [letter.id, letter]));
  const removed = offline
    ? new Set()
    : new Set(ids.filter((id) => !available.has(id)));
  for (const id of ids) {
    const letter = available.get(id);
    if (!letter) continue;
    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML =
      '<button type="button" class="list-open"></button><button type="button" class="text-button">Remove</button>';
    const [open, remove] = row.children;
    open.textContent = letter.body;
    open.onclick = async () => {
      open.disabled = true;
      try {
        const current = await readLetter(letter.id, demo);
        if (dialog.contains(list)) reading(current, "saved");
      } catch (error) {
        if (!dialog.contains(list)) return;
        if (error.status === 404) {
          local.set(
            "kept",
            local.get("kept", []).filter((id) => id !== letter.id),
          );
          row.remove();
          (list.querySelector("button") || $("#close-kept", dialog)).focus();
        }
        feedback.textContent = error.message;
      } finally {
        open.disabled = false;
      }
    };
    remove.onclick = () => {
      local.set(
        "kept",
        local.get("kept", []).filter((id) => id !== letter.id),
      );
      row.remove();
      if (!list.children.length)
        feedback.textContent = "Your collection is empty.";
      (list.querySelector("button") || $("#close-kept", dialog)).focus();
    };
    list.append(row);
  }
  if (removed.size)
    local.set(
      "kept",
      local.get("kept", []).filter((id) => !removed.has(id)),
    );
  feedback.textContent = offline
    ? "Some letters could not be checked. Try again when you’re online."
    : removed.size
      ? "Letters no longer afloat have been removed."
      : list.children.length
        ? ""
        : "Your collection is empty.";
  list.setAttribute("aria-busy", "false");
}

async function myReleases() {
  shell(
    "My releases",
    `
    <p class="sheet-note">Manage letters released from this browser.</p>
    <div class="list" id="mine-list" aria-busy="true"></div>
    <p class="notice" id="mine-status" role="status">Looking for your releases.</p>
    <div class="sheet-actions"><button class="text-button" type="button" id="to-kept">Back to kept letters</button><button class="paper-action" type="button" id="close-mine">Back to the ocean</button></div>`,
  );
  $("#to-kept", dialog).onclick = keptLetters;
  $("#close-mine", dialog).onclick = closeCurrent;
  const list = $("#mine-list", dialog);
  const feedback = $("#mine-status", dialog);
  try {
    const { boats } = await remote.mine();
    if (!dialog.contains(list)) return;
    for (const boat of boats) {
      const row = document.createElement("div");
      row.className = "list-item";
      row.innerHTML =
        '<div><p></p><small></small></div><button class="text-button" type="button">Withdraw</button>';
      $("p", row).textContent = boat.body || "Paper letter";
      $("small", row).textContent = {
        pending: "Awaiting review",
        approved: "Afloat",
        rejected: "Declined",
      }[boat.status];
      const withdraw = $("button", row);
      withdraw.onclick = async () => {
        if (withdraw.textContent === "Withdraw") {
          withdraw.textContent = "Confirm withdrawal";
          feedback.textContent =
            "Withdrawing removes your letter from the shared ocean.";
          return;
        }
        withdraw.disabled = true;
        try {
          await remote.withdraw(boat.id);
          for (const item of ocean.boats.filter((item) => item.id === boat.id))
            item.departing = true;
          row.remove();
          feedback.textContent = "Letter withdrawn.";
          (list.querySelector("button") || $("#close-mine", dialog))?.focus();
        } catch (error) {
          feedback.textContent = error.message;
          withdraw.disabled = false;
        }
      };
      list.append(row);
    }
    feedback.textContent = boats.length
      ? ""
      : "You have no releases on this browser.";
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    list.setAttribute("aria-busy", "false");
  }
}

function showAbout() {
  cancelPickup();
  setStage("about");
  shell(
    "About Paper Boats",
    `
    <div class="about-copy">
      <p>Write an anonymous letter, fold it into a paper boat, and let the water carry it. Open a passing boat to read what it holds, then return it to the current.</p>
      <p>${demo ? "The sample ocean contains fictional letters. Your sample releases stay on this screen." : "New letters wait for a moderator. Approved letters can be discovered by other visitors."}</p>
      <details><summary>Community guidelines</summary><p>Share ordinary thoughts and memories. Leave out names, contact information, links, impersonation, explicit material, hate, and threats. Report a letter if it breaks these guidelines.</p></details>
      <details><summary>Privacy and keeping letters</summary><p>Letters are anonymous to readers. The shared service uses a browser ownership cookie and limited security data. Drafts, settings, and saved references stay in this browser. Open My releases to withdraw a letter. Clearing browser data removes your proof of ownership and private collection.</p></details>
    </div>
    <div class="settings">
      <label><span id="water-label">Water</span> <select id="weather" aria-labelledby="water-label"><option value="cycle">Slow light cycle</option><option value="day">Daylight</option><option value="evening">Evening</option><option value="rain">Light rain</option></select></label>
      <label><input type="checkbox" id="ambience" /> Ambience</label>
      <label><input type="checkbox" id="effects" /> Paper and water sounds</label>
    </div>
    <div class="sheet-actions">
      <button class="text-button" type="button" id="change-mode">${demo ? "Visit the shared ocean" : "Visit the sample ocean"}</button>
      <button class="paper-action" type="button" id="back-ocean">Back to the ocean</button>
    </div>`,
  );
  const weather = $("#weather", dialog);
  weather.value = environment;
  weather.onchange = () => {
    environment = weather.value;
    ocean.environment(environment);
    storage("settings").set("environment", environment);
  };
  for (const option of ["ambience", "effects"]) {
    const button = $("#" + option, dialog);
    button.checked = audio.settings[option];
    button.onchange = () => void audio.set(option, button.checked);
  }
  $("#back-ocean", dialog).onclick = closeCurrent;
  $("#change-mode", dialog).onclick = async () => {
    await refreshing;
    closeCurrent();
    demo = !demo;
    const url = new URL(location.href);
    url.searchParams.set("demo", demo ? "1" : "0");
    history.replaceState(null, "", url);
    local = storage(demo ? "sample" : "shared");
    pool = [];
    discovered.clear();
    unavailable.clear();
    annotations = false;
    accepting = undefined;
    status("");
    ocean.setPool([], true);
    await refresh(true);
    announce(demo ? "Sample ocean." : "Shared ocean.");
  };
}

void refresh(true);
const refreshTimer = setInterval(() => {
  if (!demo && !document.hidden && stage === "ocean") void refresh();
}, 72000);
window.addEventListener("online", () => {
  if (!demo) void refresh();
});
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) {
    clearInterval(refreshTimer);
    ocean.dispose();
    audio.dispose();
  }
});

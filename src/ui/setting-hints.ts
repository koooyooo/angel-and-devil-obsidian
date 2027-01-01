/**
 * Icons next to a setting name. Cost and privacy stay visible; the longer
 * explanation opens in a popover on hover, focus, or tap.
 */

export interface SettingHintLabels {
  help: string;
  cost: string;
  privacy: string;
}

export interface SettingHintSpec {
  help?: string;
  cost?: boolean;
  privacy?: boolean;
}

const HINTS_CLASS = "aad-setting-hints";
const POPOVER_CLASS = "aad-setting-hint-popover";
const OPEN_CLASS = "is-open";
const HIDE_DELAY_MS = 180;

type HintKind = "help" | "cost" | "privacy";

interface PopoverSession {
  popover: HTMLElement;
  anchor: HTMLElement;
  pinned: boolean;
  hideTimer: number | null;
}

let session: PopoverSession | null = null;
const dismissBoundDocs = new WeakSet<Document>();

/** Puts the hint buttons on a setting name. A redraw replaces any previous set. */
export function attachSettingHints(nameEl: HTMLElement, spec: SettingHintSpec, labels: SettingHintLabels): void {
  nameEl.querySelector(`.${HINTS_CLASS}`)?.remove();
  const kinds = hintKinds(spec);
  if (kinds.length === 0) return;

  const doc = nameEl.ownerDocument;
  const group = doc.createElement("span");
  group.className = HINTS_CLASS;
  for (const kind of kinds) {
    group.appendChild(hintButton(doc, kind, hintText(kind, spec, labels), labels[kind]));
  }
  nameEl.appendChild(group);
}

/** Removes hint buttons and any open popover. */
export function clearSettingHints(root: ParentNode): void {
  closeHintPopover();
  for (const group of Array.from(root.querySelectorAll(`.${HINTS_CLASS}`))) group.remove();
}

export function closeHintPopover(): void {
  if (!session) return;
  if (session.hideTimer !== null) session.anchor.ownerDocument.defaultView?.clearTimeout(session.hideTimer);
  session.anchor.classList.remove(OPEN_CLASS);
  session.anchor.setAttribute("aria-expanded", "false");
  session.popover.remove();
  session = null;
}

function hintKinds(spec: SettingHintSpec): HintKind[] {
  const kinds: HintKind[] = [];
  if (spec.cost) kinds.push("cost");
  if (spec.privacy) kinds.push("privacy");
  if (spec.help) kinds.push("help");
  return kinds;
}

function hintText(kind: HintKind, spec: SettingHintSpec, labels: SettingHintLabels): string {
  return kind === "help" ? (spec.help ?? "") : labels[kind];
}

function hintButton(doc: Document, kind: HintKind, text: string, label: string): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = `aad-setting-hint aad-setting-hint-${kind}`;
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-expanded", "false");
  button.appendChild(hintIcon(doc, kind));

  const open = (pinned: boolean) => showHintPopover(button, text, pinned);
  button.addEventListener("mouseenter", () => open(false));
  button.addEventListener("mouseleave", () => scheduleHide(button));
  button.addEventListener("focus", () => open(false));
  button.addEventListener("blur", () => scheduleHide(button));
  button.addEventListener("click", (evt) => {
    evt.preventDefault();
    evt.stopPropagation();
    if (session?.anchor === button && session.pinned) closeHintPopover();
    else open(true);
  });
  button.addEventListener("keydown", (evt) => {
    if (evt.key === "Escape") {
      evt.preventDefault();
      closeHintPopover();
      button.blur();
    }
  });
  return button;
}

function showHintPopover(anchor: HTMLElement, text: string, pinned: boolean): void {
  const doc = anchor.ownerDocument;
  bindDismiss(doc);
  if (session?.anchor === anchor) {
    session.pinned = session.pinned || pinned;
    cancelHide();
    return;
  }
  closeHintPopover();

  const popover = doc.createElement("div");
  popover.className = POPOVER_CLASS;
  popover.setAttribute("role", "tooltip");
  popover.textContent = text;
  popover.addEventListener("mouseenter", () => cancelHide());
  popover.addEventListener("mouseleave", () => scheduleHide(anchor));
  doc.body.appendChild(popover);

  anchor.classList.add(OPEN_CLASS);
  anchor.setAttribute("aria-expanded", "true");
  session = { popover, anchor, pinned, hideTimer: null };
  placePopover(popover, anchor);
}

function scheduleHide(anchor: HTMLElement): void {
  if (!session || session.anchor !== anchor || session.pinned) return;
  cancelHide();
  const view = anchor.ownerDocument.defaultView;
  if (!view) {
    closeHintPopover();
    return;
  }
  session.hideTimer = view.setTimeout(() => closeHintPopover(), HIDE_DELAY_MS);
}

function cancelHide(): void {
  if (!session || session.hideTimer === null) return;
  session.anchor.ownerDocument.defaultView?.clearTimeout(session.hideTimer);
  session.hideTimer = null;
}

function placePopover(popover: HTMLElement, anchor: HTMLElement): void {
  const view = anchor.ownerDocument.defaultView;
  if (!view) return;
  const gap = 8;
  const margin = 8;
  const anchorBox = anchor.getBoundingClientRect();
  const popBox = popover.getBoundingClientRect();
  let left = anchorBox.left;
  let top = anchorBox.bottom + gap;
  if (left + popBox.width > view.innerWidth - margin) left = view.innerWidth - margin - popBox.width;
  if (left < margin) left = margin;
  if (top + popBox.height > view.innerHeight - margin) top = anchorBox.top - gap - popBox.height;
  if (top < margin) top = margin;
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function bindDismiss(doc: Document): void {
  if (dismissBoundDocs.has(doc)) return;
  dismissBoundDocs.add(doc);
  doc.addEventListener("pointerdown", (evt) => {
    if (!session) return;
    const target = evt.target;
    if (!(target instanceof Node)) return;
    if (session.anchor.contains(target) || session.popover.contains(target)) return;
    closeHintPopover();
  });
  doc.addEventListener("keydown", (evt) => {
    if (evt.key === "Escape") closeHintPopover();
  });
  doc.defaultView?.addEventListener("resize", () => closeHintPopover());
  doc.addEventListener("scroll", () => closeHintPopover(), true);
}

function hintIcon(doc: Document, kind: HintKind): SVGElement {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (kind === "help") {
    svg.append(
      circle(doc, "8", "8", "6.25"),
      path(doc, "M8 7.1v4.1"),
      circle(doc, "8", "4.85", "0.7", true),
    );
  } else if (kind === "cost") {
    svg.append(
      circle(doc, "8", "8", "6.25"),
      path(doc, "M8 3.7v8.6"),
      path(doc, "M10.15 5.55c-.4-.7-1.15-1.1-2.15-1.1-1.35 0-2.25.7-2.25 1.75 0 2.35 4.5 1.2 4.5 3.5 0 1.1-.95 1.85-2.35 1.85-1.1 0-1.95-.45-2.4-1.2"),
    );
  } else {
    svg.append(
      path(doc, "M8 1.7 13.2 3.6v4.15c0 3.05-2.15 5.2-5.2 6.05-3.05-.85-5.2-3-5.2-6.05V3.6L8 1.7z"),
      path(doc, "M8 6.1v3.3"),
      circle(doc, "8", "11.15", "0.65", true),
    );
  }
  return svg;
}

function circle(doc: Document, cx: string, cy: string, r: string, filled = false): SVGElement {
  const el = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
  el.setAttribute("cx", cx);
  el.setAttribute("cy", cy);
  el.setAttribute("r", r);
  if (filled) el.setAttribute("fill", "currentColor");
  else {
    el.setAttribute("fill", "none");
    el.setAttribute("stroke", "currentColor");
    el.setAttribute("stroke-width", "1.4");
  }
  return el;
}

function path(doc: Document, d: string): SVGElement {
  const el = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  el.setAttribute("d", d);
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", "1.4");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  return el;
}

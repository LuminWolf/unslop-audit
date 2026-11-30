import type { Guard } from "./types.js";

const COLOR_TOKEN =
  /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi;
const NAMED_HUE =
  /\b(?:purple|violet|fuchsia|indigo|magenta|rebeccapurple|cyan|teal|aqua|blue|pink|orange|green|red|yellow|gold)\b/gi;
const NEON_HEX = [
  "#a855f7",
  "#8b5cf6",
  "#7c3aed",
  "#6366f1",
  "#6d28d9",
  "#c084fc",
  "#a78bfa",
  "#06b6d4",
  "#22d3ee",
  "#3b82f6",
  "#ec4899",
];

function matches(regex: RegExp, text: string): RegExpExecArray[] {
  const global = regex.global
    ? regex
    : new RegExp(regex.source, `${regex.flags}g`);
  return Array.from(text.matchAll(global));
}

function digits(text: string): number[] {
  return matches(/\d+/g, text).map((match) => Number(match[0]));
}

function isChromatic(token: string): boolean {
  const normalized = token.trim();
  if (normalized.startsWith("#")) {
    let hexDigits = normalized.slice(1);
    if (hexDigits.length === 3) {
      hexDigits = Array.from(hexDigits, (char) => char + char).join("");
    }
    const red = Number.parseInt(hexDigits.slice(0, 2), 16);
    const green = Number.parseInt(hexDigits.slice(2, 4), 16);
    const blue = Number.parseInt(hexDigits.slice(4, 6), 16);
    if ([red, green, blue].some((value) => Number.isNaN(value))) return false;
    return Math.max(red, green, blue) - Math.min(red, green, blue) > 24;
  }
  if (normalized.startsWith("rgb")) {
    const numbers = digits(normalized).slice(0, 3);
    return (
      numbers.length === 3 && Math.max(...numbers) - Math.min(...numbers) > 24
    );
  }
  return true;
}

export function hasChroma(body: string): boolean {
  if (body.match(NAMED_HUE)) return true;
  return matches(COLOR_TOKEN, body).some((match) => isChromatic(match[0]));
}

export function hasNeon(body: string): boolean {
  const lowerBody = body.toLowerCase();
  if (NEON_HEX.some((neonHex) => lowerBody.includes(neonHex))) return true;
  if (
    lowerBody.match(NAMED_HUE) &&
    /purple|violet|fuchsia|indigo|cyan|teal|magenta/.test(lowerBody)
  ) {
    return true;
  }
  for (const match of matches(COLOR_TOKEN, lowerBody)) {
    const token = match[0];
    if (!token.startsWith("rgb") && !token.startsWith("#")) continue;
    if (!isChromatic(token)) continue;
    if (token.startsWith("rgb")) {
      const numbers = digits(token).slice(0, 3);
      if (numbers.length === 3 && numbers[2] - numbers[0] > 40) return true;
    } else {
      let hexDigits = token.slice(1);
      if (hexDigits.length === 3) {
        hexDigits = Array.from(hexDigits, (char) => char + char).join("");
      }
      const red = Number.parseInt(hexDigits.slice(0, 2), 16);
      const blue = Number.parseInt(hexDigits.slice(4, 6), 16);
      if (!Number.isNaN(red) && !Number.isNaN(blue) && blue - red > 40) {
        return true;
      }
    }
  }
  return false;
}

const PURPLE_NAMES =
  /\b(?:purple|violet|fuchsia|indigo|magenta|rebeccapurple)\b/i;
const CONTROL_SELECTOR = /\b(?:button|a|input|select|textarea)\b/i;
const STATE_SELECTOR = /::?(?:hover|focus|active|visited|disabled|checked)\b/i;
const OPEN_TAG = /^<([a-zA-Z][\w:-]*)>/;

function colorChannels(token: string): [number, number, number] | null {
  const normalized = token.trim().toLowerCase();
  if (normalized.startsWith("#")) {
    let hex = normalized.slice(1);
    if (hex.length === 3) hex = Array.from(hex, (char) => char + char).join("");
    if (!/^[0-9a-f]{6}$/.test(hex)) return null;
    return [
      Number.parseInt(hex.slice(0, 2), 16),
      Number.parseInt(hex.slice(2, 4), 16),
      Number.parseInt(hex.slice(4, 6), 16),
    ];
  }
  if (normalized.startsWith("rgb")) {
    const numbers = digits(normalized).slice(0, 3);
    if (numbers.length !== 3) return null;
    return [numbers[0], numbers[1], numbers[2]];
  }
  return null;
}

export function isPurpleOrIndigo(token: string): boolean {
  const normalized = token.trim().toLowerCase();
  if (PURPLE_NAMES.test(normalized)) return true;
  const channels = colorChannels(normalized);
  if (!channels) return false;
  const [red, green, blue] = channels;
  return blue - green > 40 && red - green > 20;
}

export const isLargeSurface: Guard = (text, match) => {
  const head = text.slice(Math.max(0, match.index - 240), match.index);
  const brace = head.lastIndexOf("{");
  if (brace < 0) return true;
  const start =
    Math.max(
      head.lastIndexOf("}", brace),
      head.lastIndexOf(";", brace),
      head.lastIndexOf(">", brace),
    ) + 1;
  const selector = head.slice(start, brace);
  return !(CONTROL_SELECTOR.test(selector) || STATE_SELECTOR.test(selector));
};

export const offGridGuard: Guard = (_text, match) => {
  const values = matches(/(\d+)px\b/gi, match[1]).map((hit) => Number(hit[1]));
  return values.some((value) => value % 4 !== 0 && value !== 2);
};

export const sameHueClassGuard: Guard = (value) => {
  const fromMatch = matches(/\bfrom-([a-z]+)-\d+\b/gi, value)[0];
  const toMatch = matches(/\bto-([a-z]+)-\d+\b/gi, value)[0];
  return !(
    fromMatch &&
    toMatch &&
    fromMatch[1].toLowerCase() === toMatch[1].toLowerCase()
  );
};

export function hasClass(value: string, name: string): boolean {
  return new RegExp(`\\b${escapeRegExp(name)}\\b`, "i").test(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const inPseudoElement: Guard = (text, match) => {
  const head = text.slice(Math.max(0, match.index - 240), match.index);
  const brace = head.lastIndexOf("{");
  if (brace < 0) return false;
  const start =
    Math.max(
      head.lastIndexOf("}", brace),
      head.lastIndexOf(";", brace),
      head.lastIndexOf(">", brace),
    ) + 1;
  const selector = head.slice(start, brace);
  return /::?(?:placeholder|selection|-webkit-input-placeholder)\b/i.test(
    selector,
  );
};

export const isTextNodeBang: Guard = (text, match) => {
  const previous = match.index ? text[match.index - 1] : "";
  const following = text.slice(match.index + match[0].length).trimStart();
  if (
    previous === "<" ||
    previous === "=" ||
    following.startsWith("=") ||
    /^important/i.test(following)
  ) {
    return false;
  }
  const leftAngle = text.lastIndexOf("<", match.index);
  if (leftAngle < 0) return false;
  const rightAngle = text.indexOf(">", leftAngle);
  if (rightAngle < 0 || rightAngle >= match.index) return false;
  const opening = OPEN_TAG.exec(text.slice(leftAngle, rightAngle + 1));
  if (!opening) return false;
  const tailEnd = match.index + match[0].length + 200;
  const tail = text.slice(match.index + match[0].length, tailEnd);
  return new RegExp(`</${escapeRegExp(opening[1])}\\s*>`, "i").test(tail);
};

export const unqualifiedChangeGuard: Guard = (text, match) => {
  const following = text.slice(
    match.index + match[0].length,
    match.index + match[0].length + 60,
  );
  return !/\bvs\b|compared|last\s+\w+|previous|同比|环比/i.test(following);
};

export const numberFormatGuard: Guard = (text) => {
  const amounts = matches(/\$\s*\d[\d,]*(?:\.\d+)?/g, text).map(
    (match) => match[0],
  );
  if (!amounts.length) return false;
  const decimals = new Set(
    amounts.map((amount) => (amount.includes(".") ? amount.split(".")[1].length : 0)),
  );
  if (decimals.size > 1) return true;
  return !text.includes("tabular-nums");
};

export const iconInconsistentGuard: Guard = (text) => {
  const svgs = matches(/<svg\b[^>]*>/gi, text).map((match) => match[0]);
  const widths = new Set<string>();
  const strokes = new Set<string>();
  for (const svg of svgs) {
    for (const match of matches(/\bwidth="(\d+)"/g, svg)) widths.add(match[1]);
    for (const match of matches(/\bstroke-width="([\d.]+)"/g, svg)) {
      strokes.add(match[1]);
    }
  }
  return widths.size > 1 || strokes.size > 1;
};

export const tooManyActionsGuard: Guard = (text) => {
  const positions = matches(/<button\b/gi, text).map((match) => match.index);
  return (
    positions.length >= 3 && positions[positions.length - 1] - positions[0] < 320
  );
};

export const rtlGuard: Guard = (text) =>
  !/\bdir\s*=\s*["']rtl["']/i.test(text);

export const trailingPeriodGuard: Guard = (_text, match) =>
  !/\.\s+[A-Z]/.test(match[1]);

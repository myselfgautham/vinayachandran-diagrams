import type { APIRoute } from "astro";

/** A single SVG <path> used by the "svg" special property. */
interface DiagramPath {
  /** Path data (the `d` attribute). */
  d: string;
  /** Fill colour as a hex value or "none". Defaults to black. */
  fill?: string;
  /** Stroke colour as a hex value or "none". Defaults to "none". */
  stroke?: string;
  /** Stroke width in viewBox units (0-10). Defaults to 1.5. */
  strokeWidth?: number;
}

/** Content for the white (bottom) diamond: either short text or vector paths. */
type SpecialContent =
  | {
      type: "text";
      value: string;
    }
  | {
      type: "svg";
      viewBox?: string;
      paths: DiagramPath[];
    };

/** Fully validated request payload. */
interface DiagramInput {
  severity: string;
  priority: string;
  reproducibility: string;
  special: SpecialContent;
}

/** Vertical extent of a glyph, in em units measured up from the baseline. */
type GlyphBounds = readonly [bottom: number, top: number];

// Render on demand: the output depends on the request body.
export const prerender = false;

/** Fill colour of each diamond, plus the divider/border colour. */
const COLORS = {
  priority: "#C92F35",
  severity: "#06458B",
  reproducibility: "#708900",
  special: "#FFFFFF",
  border: "#111111",
};

/** Maximum accepted request body, in characters/bytes. */
const MAX_REQUEST_SIZE = 80_000;

/** Width (in SVG units) text may occupy inside a coloured diamond. */
const DIAMOND_TEXT_WIDTH = 340;

/** Width (in SVG units) text may occupy inside the white special diamond. */
const SPECIAL_TEXT_WIDTH = 360;

/**
 * Approximate vertical bounds of glyphs in Arial/Helvetica, in em units
 * above the baseline.
 *
 * SVG positions text by its baseline, so "centred" text only looks centred
 * if we know where the visible ink sits relative to that baseline. Digits and
 * capitals span roughly 0 to 0.716em, but a symbol such as "*" only occupies
 * the upper part of that range. Using one fixed offset for every character
 * leaves such symbols visibly too high.
 */
const CAP_BOUNDS: GlyphBounds = [0, 0.716];
const ASCENDER_BOUNDS: GlyphBounds = [0, 0.73];
const X_HEIGHT_BOUNDS: GlyphBounds = [0, 0.519];
const DESCENDER_BOUNDS: GlyphBounds = [-0.21, 0.519];

const GLYPH_BOUNDS: Record<string, GlyphBounds> = {
  // Lowercase letters with ascenders.
  ...Object.fromEntries([..."bdfhiklt"].map((c) => [c, ASCENDER_BOUNDS])),
  j: [-0.21, 0.73],

  // Lowercase letters that fit within the x-height.
  ...Object.fromEntries([..."acemnorsuvwxz"].map((c) => [c, X_HEIGHT_BOUNDS])),

  // Lowercase letters with descenders.
  ...Object.fromEntries([..."gpqy"].map((c) => [c, DESCENDER_BOUNDS])),

  // Symbols that sit high, low or in the middle of the line.
  "*": [0.43, 0.716],
  "^": [0.3, 0.716],
  '"': [0.45, 0.716],
  "'": [0.45, 0.716],
  "`": [0.5, 0.716],
  "°": [0.45, 0.716],
  "-": [0.22, 0.32],
  "+": [0.1, 0.6],
  "=": [0.17, 0.55],
  "~": [0.2, 0.4],
  "×": [0.1, 0.55],
  "•": [0.2, 0.5],
  _: [-0.125, -0.07],
  ".": [0, 0.1],
  ",": [-0.15, 0.1],
  ":": [0, 0.52],
  ";": [-0.15, 0.52],
  "/": [-0.01, 0.73],
  "\\": [-0.01, 0.73],
  "|": [-0.21, 0.73],
  "(": [-0.21, 0.73],
  ")": [-0.21, 0.73],
  "[": [-0.21, 0.73],
  "]": [-0.21, 0.73],
  "{": [-0.21, 0.73],
  "}": [-0.21, 0.73],
};

/** Escapes a string for safe use in XML text nodes and attribute values. */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Type guard for plain JSON objects (excludes null and arrays). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Type guard for user-supplied text: a non-blank string within the length
 * limit (counted in Unicode code points) that contains no control characters.
 */
function isValidText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Array.from(value).length <= maxLength &&
    !/[\u0000-\u001F\u007F]/.test(value)
  );
}

/**
 * Type guard for colours. Only 3/6-digit hex values and "none" are accepted,
 * so nothing user-controlled can break out of an SVG attribute.
 */
function isSafeColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) || value === "none")
  );
}

/**
 * Picks a font size so the text fits the available width.
 *
 * Assumes an average glyph width of about 0.62em for bold Arial, which is
 * a safe upper bound for digits and most capitals.
 */
function calculateFontSize(
  value: string,
  maxWidth: number,
  maxFontSize: number,
): number {
  const characterCount = Math.max(Array.from(value).length, 1);

  return Math.floor(Math.min(maxFontSize, maxWidth / (characterCount * 0.62)));
}

/**
 * Returns the vertical centre of the text's visible ink, in em units above
 * the baseline.
 *
 * The bounds of every character are merged (lowest bottom, highest top), so
 * a mixed string such as "P*" is centred as a whole, not per character.
 * Characters missing from the table are treated like digits and capitals.
 */
function getInkCenter(value: string): number {
  let bottom = Infinity;
  let top = -Infinity;

  for (const char of Array.from(value)) {
    const [glyphBottom, glyphTop] = GLYPH_BOUNDS[char] ?? CAP_BOUNDS;

    bottom = Math.min(bottom, glyphBottom);
    top = Math.max(top, glyphTop);
  }

  return (bottom + top) / 2;
}

/**
 * Validates the `special` property.
 *
 * Text content is limited to 20 characters. SVG content is restricted to a
 * valid viewBox and up to 12 paths whose data only contains path commands and
 * numbers. Returns a normalised copy, or null when anything is invalid.
 */
function validateSpecial(value: unknown): SpecialContent | null {
  if (!isRecord(value)) {
    return null;
  }

  if (value.type === "text") {
    if (!isValidText(value.value, 20)) {
      return null;
    }

    return {
      type: "text",
      value: value.value.trim(),
    };
  }

  if (value.type === "svg") {
    // The viewBox must be four finite numbers with a positive width and height.
    const viewBox =
      typeof value.viewBox === "string" ? value.viewBox.trim() : "0 0 24 24";

    const numbers = viewBox.split(/[\s,]+/).map(Number);

    if (
      numbers.length !== 4 ||
      numbers.some((n) => !Number.isFinite(n)) ||
      numbers[2] <= 0 ||
      numbers[3] <= 0
    ) {
      return null;
    }

    if (
      !Array.isArray(value.paths) ||
      value.paths.length === 0 ||
      value.paths.length > 12
    ) {
      return null;
    }

    // Path data may only contain path commands, digits and separators.
    const pathPattern = /^[MmZzLlHhVvCcSsQqTtAa0-9eE+.,\s-]+$/;

    const paths: DiagramPath[] = [];

    for (const item of value.paths) {
      if (!isRecord(item)) {
        return null;
      }

      if (
        typeof item.d !== "string" ||
        item.d.length === 0 ||
        item.d.length > 5000 ||
        !pathPattern.test(item.d)
      ) {
        return null;
      }

      // Apply defaults before validating, so omitted values always pass.
      const fill = item.fill === undefined ? "#000000" : item.fill;
      const stroke = item.stroke === undefined ? "none" : item.stroke;
      const strokeWidth =
        item.strokeWidth === undefined ? 1.5 : item.strokeWidth;

      if (
        !isSafeColor(fill) ||
        !isSafeColor(stroke) ||
        typeof strokeWidth !== "number" ||
        !Number.isFinite(strokeWidth) ||
        strokeWidth < 0 ||
        strokeWidth > 10
      ) {
        return null;
      }

      paths.push({
        d: item.d,
        fill,
        stroke,
        strokeWidth,
      });
    }

    return {
      type: "svg",
      viewBox: numbers.join(" "),
      paths,
    };
  }

  return null;
}

/**
 * Validates the whole request body.
 * Returns a trimmed, typed payload, or null when any field is invalid.
 */
function validateInput(body: unknown): DiagramInput | null {
  if (!isRecord(body)) {
    return null;
  }

  if (
    !isValidText(body.severity, 8) ||
    !isValidText(body.priority, 8) ||
    !isValidText(body.reproducibility, 8)
  ) {
    return null;
  }

  const special = validateSpecial(body.special);

  if (!special) {
    return null;
  }

  return {
    severity: body.severity.trim(),
    priority: body.priority.trim(),
    reproducibility: body.reproducibility.trim(),
    special,
  };
}

/**
 * Renders text centred on the local origin (0, 0), both horizontally and
 * vertically.
 *
 * Horizontal centring uses `text-anchor="middle"`. Vertical centring moves
 * the baseline down by the ink centre (see `getInkCenter`), so digits,
 * letters and symbols such as "*" all appear centred. The caller positions
 * the text by wrapping it in a `<g transform="translate(x y)">`.
 */
function renderCenteredText(
  value: string,
  color: string,
  maxWidth: number,
  maxFontSize: number,
): string {
  const size = calculateFontSize(value, maxWidth, maxFontSize);
  const baselineY = (getInkCenter(value) * size).toFixed(2);

  return `
    <text
      x="0"
      y="${baselineY}"
      font-size="${size}"
      fill="${color}"
      font-family="Arial, Helvetica, sans-serif"
      font-weight="bold"
      text-anchor="middle"
    >${escapeXml(value)}</text>
  `;
}

/**
 * Renders the content of the white diamond, centred on the local origin.
 * Text uses the same centring as the other diamonds; SVG paths are scaled
 * into a 180x180 box using the supplied viewBox.
 */
function renderSpecial(special: SpecialContent): string {
  if (special.type === "text") {
    return renderCenteredText(
      special.value,
      "#000000",
      SPECIAL_TEXT_WIDTH,
      110,
    );
  }

  const paths = special.paths
    .map(
      (path) => `
        <path
          d="${escapeXml(path.d)}"
          fill="${path.fill ?? "#000000"}"
          stroke="${path.stroke ?? "none"}"
          stroke-width="${path.strokeWidth ?? 1.5}"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      `,
    )
    .join("");

  // A nested <svg> scales the user's viewBox into a box centred on the origin.
  return `
    <svg
      x="-90"
      y="-90"
      width="180"
      height="180"
      viewBox="${escapeXml(special.viewBox ?? "0 0 24 24")}"
      preserveAspectRatio="xMidYMid meet"
    >
      ${paths}
    </svg>
  `;
}

/**
 * Builds the complete diagram as an SVG document string.
 *
 * Layout (1000x1000 canvas, four diamonds meeting at the centre):
 *
 *            Priority (red)
 *   Severity (blue)   Reproducibility (green)
 *            Special (white)
 *
 * The viewBox is padded by 8 units so the outer border is not clipped.
 */
function renderDiagram(input: DiagramInput): string {
  const textWidth = DIAMOND_TEXT_WIDTH;

  const priority = renderCenteredText(
    input.priority,
    "#FFFFFF",
    textWidth,
    180,
  );
  const severity = renderCenteredText(
    input.severity,
    "#FFFFFF",
    textWidth,
    180,
  );
  const reproducibility = renderCenteredText(
    input.reproducibility,
    "#FFFFFF",
    textWidth,
    180,
  );
  const special = renderSpecial(input.special);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg
  xmlns="http://www.w3.org/2000/svg"
  width="1000"
  height="1000"
  viewBox="-8 -8 1016 1016"
  preserveAspectRatio="xMidYMid meet"
  role="img"
  aria-labelledby="title description"
>
  <title id="title">Vinayachandran Diagram</title>

  <desc id="description">
    A visual representation of software error severity,
    priority, ease of reproduction, and special properties.
  </desc>

  <polygon points="500,0 750,250 500,500 250,250" fill="${COLORS.priority}"/>
  <polygon points="0,500 250,250 500,500 250,750" fill="${COLORS.severity}"/>
  <polygon points="1000,500 750,250 500,500 750,750" fill="${COLORS.reproducibility}"/>
  <polygon points="500,1000 750,750 500,500 250,750" fill="${COLORS.special}"/>

  <g
    fill="none"
    stroke="${COLORS.border}"
    stroke-width="5"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <path d="M250 250 L500 500"/>
    <path d="M750 250 L500 500"/>
    <path d="M750 750 L500 500"/>
    <path d="M250 750 L500 500"/>
    <path d="M500 0 L1000 500 L500 1000 L0 500 Z"/>
  </g>

  <g transform="translate(500 250)">${priority}</g>
  <g transform="translate(250 500)">${severity}</g>
  <g transform="translate(750 500)">${reproducibility}</g>
  <g transform="translate(500 750)">${special}</g>
</svg>`;
}

/**
 * POST /api/<this route>
 *
 * Accepts a JSON body with `severity`, `priority`, `reproducibility`
 * (short strings) and `special` (text or SVG paths), and responds with the
 * rendered diagram as `image/svg+xml`.
 *
 * Responses: 200 SVG, 400 invalid JSON or parameters, 413 body too large.
 */
export const POST: APIRoute = async ({ request }) => {
  // Cheap early rejection using the declared size, when the client sends one.
  const contentLength = Number(request.headers.get("content-length") ?? 0);

  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_SIZE) {
    return Response.json(
      { error: "Request body is too large." },
      { status: 413 },
    );
  }

  // The header can be missing or wrong, so check the real body size as well.
  let body: unknown;

  try {
    const rawBody = await request.text();

    if (rawBody.length > MAX_REQUEST_SIZE) {
      return Response.json(
        { error: "Request body is too large." },
        { status: 413 },
      );
    }

    body = JSON.parse(rawBody);
  } catch {
    return Response.json(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const input = validateInput(body);

  if (!input) {
    return Response.json(
      {
        error: "Invalid diagram parameters.",
        expected: {
          severity: "String, maximum 8 characters.",
          priority: "String, maximum 8 characters.",
          reproducibility: "String, maximum 8 characters.",
          special: {
            type: "text or svg",
            value: "Required for text.",
            paths: "Required for svg.",
          },
        },
      },
      { status: 400 },
    );
  }

  const svg = renderDiagram(input);

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Disposition": 'inline; filename="vinayachandran-diagram.svg"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
};

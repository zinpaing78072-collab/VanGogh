#!/usr/bin/env node
/* Authoring-time guard for the theme sheets.
 *
 * docs/themes.md states two rules that nothing fails on until a human notices:
 *
 *   1. A theme decorates, it never reflows. The column ladder belongs to
 *      base.css.
 *   2. Only ease what the compositor can carry. On card-sized artwork a
 *      `filter` or `box-shadow` tween re-rasterizes the surface every frame,
 *      which is the stutter that made Liquid Neon and Dark Platinum feel
 *      rougher than Starry Night.
 *
 * preview/check.js proves the runtime behaviour, but only for the skins the
 * page actually loads and only for the card it hovers. This scans the sheets
 * themselves, so a rule that no test drives still fails before it ships.
 *
 * `npm run check:themes`, `npm run verify` and .githooks/pre-commit call this.
 * Pass one or more files to check something other than frontend/public/.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

// Card-sized artwork: a tween on these repaints a big surface every frame.
// Small controls (nav icon, icon button, search button, provider chip) may
// still ease filter/box-shadow; their area is tiny and the glow is the look.
const ARTWORK = /-card\b|card-(poster|cover)\b|-(sim|rel)-(card|poster)\b|(poster|cover)-frame\b|artwork\b|-still\b|hero-cover\b/;
const HEAVY = new Set(["filter", "box-shadow", "backdrop-filter"]);

function targets() {
  const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  if (args.length > 0) return args;
  const dir = path.join(root, "frontend", "public");
  return fs.readdirSync(dir)
    .filter((name) => /^theme-[a-z0-9]+\.css$/.test(name))
    .sort()
    .map((name) => path.join(dir, name));
}

// Keep byte offsets (and therefore line numbers) intact: replace every
// comment character except newlines with a space.
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

function lineAt(css, offset) {
  return css.slice(0, offset).split("\n").length;
}

function problemsIn(file) {
  const css = stripComments(fs.readFileSync(file, "utf8"));
  const problems = [];

  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim().replace(/\s+/g, " ");
    if (!ARTWORK.test(selector)) continue;
    const bodyStart = rule.index + rule[0].indexOf("{") + 1;
    for (const decl of rule[2].matchAll(/(?:^|;)\s*(transition(?:-property)?)\s*:\s*([^;]+)/g)) {
      const properties = decl[2].split(",").map((part) => part.trim().split(/\s+/)[0]);
      const heavy = [...new Set(properties.filter((property) => HEAVY.has(property)))];
      if (heavy.length === 0) continue;
      problems.push({
        line: lineAt(css, bodyStart + decl.index),
        message: selector + " transitions " + heavy.join(", "),
        fix: "keep the grade/glow static and transition only transform, border-color, "
          + "background-color, color or opacity"
      });
    }
  }

  for (const media of css.matchAll(/@media[^{]*\b(?:min|max)-width\b/g)) {
    problems.push({
      line: lineAt(css, media.index),
      message: "width media query in a theme sheet",
      fix: "the column ladder belongs to base.css; a theme decorates, it never reflows"
    });
  }

  return problems.sort((a, b) => a.line - b.line);
}

let failures = 0;
for (const file of targets()) {
  const relative = path.relative(root, path.resolve(file)) || file;
  const problems = problemsIn(file);
  for (const problem of problems) {
    failures++;
    console.error("check-themes: " + relative + ":" + problem.line + ": " + problem.message);
    console.error("  fix: " + problem.fix);
  }
}

if (failures > 0) {
  console.error("check-themes: " + failures + " problem" + (failures === 1 ? "" : "s")
    + " in " + targets().length + " sheet" + (targets().length === 1 ? "" : "s") + ".");
  process.exit(1);
}

console.log("check-themes: " + targets().length + " sheet"
  + (targets().length === 1 ? "" : "s") + " keep card motion composited.");

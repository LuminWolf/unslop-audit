import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** 依赖缺失时返回 null，让调用方安静回退到文本路径。 */
function load(specifier: string): any | null {
  try {
    const module = require(specifier);
    return module?.default ?? module;
  } catch {
    return null;
  }
}

function pick(module: any, keys: string[]): any | null {
  for (const key of keys) {
    const candidate = module?.[key];
    if (candidate) return candidate;
  }
  return module ?? null;
}

export function loadGrammar(specifier: string, keys: string[]): any | null {
  const module = load(specifier);
  if (!module) return null;
  return pick(module, keys);
}

export function loadParserClass(): any | null {
  const module = load("tree-sitter");
  if (!module) return null;
  return module.Parser ?? module;
}

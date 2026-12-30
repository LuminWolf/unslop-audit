// 只读取 JSX 使用点能静态确定的值，不执行项目代码。
const helpers = new Set(["cn", "cx", "clsx", "classnames", "classNames"]);
const wrappers = new Set(["JSXExpressionContainer", "TSAsExpression", "TSSatisfiesExpression",
  "TSNonNullExpression", "TSTypeAssertion", "ParenthesizedExpression"]);
const MAX_DEPTH = 12;
const MAX_VARIANTS = 16;
// 限制重复引用常量的展开量，例如 cx(a, a) 再被多层复用的情况。
const MAX_NODES = 256;
const MAX_LENGTH = 16384;
const UNKNOWN = "\0";

function initializer(id, source) {
  for (let scope = source.getScope(id); scope; scope = scope.upper) {
    const binding = scope.set.get(id.name);
    if (!binding) continue;
    const [def] = binding.defs;
    // 参数、解构和可变绑定也会遮蔽外层同名常量。
    if (binding.defs.length !== 1 || def.type !== "Variable" ||
        def.parent?.kind !== "const" || def.node.id.type !== "Identifier") return;
    return def.node.init;
  }
}

function unwrap(node, source) {
  for (let i = 0; node && i < MAX_DEPTH; i++) {
    if (wrappers.has(node.type)) node = node.expression;
    else if (node.type === "Identifier") node = initializer(node, source);
    else return node;
  }
}

function literal(input, source, depth = 0, budget = { left: MAX_NODES }) {
  if (depth > MAX_DEPTH || --budget.left < 0) return;
  const node = unwrap(input, source);
  const read = child => literal(child, source, depth + 1, budget);
  switch (node?.type) {
    case "Literal":
      if (["string", "number", "boolean"].includes(typeof node.value)) return node.value;
      break;
    case "UnaryExpression": {
      const value = read(node.argument);
      if (node.operator === "-" && typeof value === "number") return -value;
      break;
    }
    case "BinaryExpression": {
      if (node.operator !== "+") return;
      const left = read(node.left);
      const right = read(node.right);
      if (left === undefined || right === undefined) return;
      const result = left + right;
      if (typeof result !== "string" || result.length <= MAX_LENGTH) return result;
      break;
    }
    case "TemplateLiteral": {
      let text = node.quasis[0].value.cooked;
      for (const [i, expr] of node.expressions.entries()) {
        const part = read(expr);
        if (part === undefined) return;
        text += part + node.quasis[i + 1].value.cooked;
        if (text.length > MAX_LENGTH) return;
      }
      return text;
    }
  }
}

function keyOf(prop) {
  if (prop.type !== "Property" || prop.computed || prop.kind !== "init") return;
  return prop.key.name ?? prop.key.value;
}

// 三元表达式的两支各自检查，避免把不能同时出现的类合成一组。
function combine(left, right, separator) {
  const result = [];
  for (const a of left) {
    for (const b of right) {
      if (a.length + b.length > MAX_LENGTH) return [UNKNOWN];
      result.push(a + separator + b);
      if (result.length === MAX_VARIANTS) return result;
    }
  }
  return result;
}

function classValues(input, source, depth = 0, budget = { left: MAX_NODES }) {
  if (depth > MAX_DEPTH || --budget.left < 0) return [UNKNOWN];
  const node = unwrap(input, source);
  const visit = child => classValues(child, source, depth + 1, budget);
  if (node?.type === "ConditionalExpression") {
    const test = literal(node.test, source);
    if (test !== undefined) return visit(test ? node.consequent : node.alternate);
    return [...visit(node.consequent), ...visit(node.alternate)].slice(0, MAX_VARIANTS);
  }
  if (node?.type === "LogicalExpression") {
    const left = literal(node.left, source);
    if (node.operator === "&&") return left !== undefined && !left ? [""] : visit(node.right);
    if (left !== undefined) return left || node.operator === "??" ? visit(node.left) : visit(node.right);
    return [...visit(node.left), ...visit(node.right)].slice(0, MAX_VARIANTS);
  }
  if (node?.type === "TemplateLiteral") {
    let values = [node.quasis[0].value.cooked];
    for (const [i, expr] of node.expressions.entries()) {
      values = combine(values, visit(expr), "").map(s => s + node.quasis[i + 1].value.cooked);
    }
    return values;
  }
  if (node?.type === "ArrayExpression" ||
      (node?.type === "CallExpression" && helpers.has(node.callee.name))) {
    let values = [""];
    for (const arg of node.elements ?? node.arguments) {
      if (budget.left <= 0) break;
      values = combine(values, visit(arg), " ");
    }
    return values;
  }
  if (node?.type === "ObjectExpression") {
    const keys = [];
    for (const prop of node.properties) {
      const key = keyOf(prop);
      if (typeof key !== "string") continue;
      const active = literal(prop.value, source);
      if (active === undefined || active) keys.push(key);
    }
    return [keys.join(" ")];
  }
  const value = literal(node, source);
  if (value === undefined && node?.type === "BinaryExpression" && node.operator === "+") {
    return combine(visit(node.left), visit(node.right), "");
  }
  return [value === undefined ? UNKNOWN : String(value)];
}

// 所有启用的规则共享同一节点的提取结果。弱引用不保留已处理的文件。
const classCache = new WeakMap();
export function classes(attr, source) {
  if (!classCache.has(attr)) {
    const values = classValues(attr.value, source);
    classCache.set(attr, values.map(value => {
      const raw = value.split(/\s+/).filter(t => t && !t.includes(UNKNOWN));
      const tokens = raw.map(t => t.replace(/^(?:[\w-]+:)*!?/, "").replace(/!$/, ""));
      return { raw, tokens };
    }));
  }
  return classCache.get(attr);
}

const styleCache = new WeakMap();
export function declarations(attr, source) {
  if (!styleCache.has(attr)) {
    const entries = new Map();
    let remaining = MAX_NODES;
    function collect(input, depth) {
      const object = unwrap(input, source);
      // 后面的展开属性可能覆盖前面的声明。无法解析时只保留其后可确定的值。
      if (object?.type !== "ObjectExpression" || depth > MAX_DEPTH) {
        entries.clear();
        return;
      }
      for (const prop of object.properties) {
        if (--remaining < 0) return entries.clear();
        if (prop.type === "SpreadElement") {
          collect(prop.argument, depth + 1);
          continue;
        }
        const key = keyOf(prop);
        if (typeof key !== "string") continue;
        const name = key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
        const value = literal(prop.value, source);
        if (typeof value !== "number" && typeof value !== "string") {
          entries.delete(name);
          continue;
        }
        const node = prop.range[0] >= attr.range[0] && prop.range[1] <= attr.range[1] ? prop : attr;
        entries.set(name, { name, value, node });
      }
    }
    collect(attr.value, 0);
    styleCache.set(attr, [...entries.values()]);
  }
  return styleCache.get(attr);
}

export function attribute(opening, name) {
  return opening?.attributes.find(attr => attr.type === "JSXAttribute" && attr.name.name === name);
}

export function attributeValue(opening, name, source) {
  return literal(attribute(opening, name)?.value, source);
}

const textCache = new WeakMap();
const nonCopy = new Set(["style", "script", "pre", "code"]);

function isCopy(element) {
  for (let node = element; node; node = node.parent) {
    if (nonCopy.has(node.openingElement?.name.name)) return false;
    if (node.type !== "JSXElement" && node.type !== "JSXFragment") break;
  }
  return true;
}

export function copy(element, source) {
  if (!textCache.has(element)) {
    const chunks = [];
    let run;
    if (isCopy(element)) {
      for (const child of element.children) {
        const value = child.type === "JSXText" ? child.value : literal(child, source);
        if (typeof value !== "string" && typeof value !== "number") {
          run = undefined;
          continue;
        }
        if (!run) {
          if (typeof value === "string" && !value.trim()) continue;
          run = { node: child, text: "" };
          chunks.push(run);
        }
        run.text += value;
      }
    }
    textCache.set(element, chunks.filter(chunk => chunk.text.trim()));
  }
  return textCache.get(element);
}

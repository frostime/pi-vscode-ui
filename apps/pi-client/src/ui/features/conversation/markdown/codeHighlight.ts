import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/core";
import xml from "highlight.js/lib/languages/xml";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import markdown from "highlight.js/lib/languages/markdown";
import diff from "highlight.js/lib/languages/diff";
import graphql from "highlight.js/lib/languages/graphql";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import plaintext from "highlight.js/lib/languages/plaintext";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";
import typescript from "highlight.js/lib/languages/typescript";

import { upgradeWhenUnselected } from "./onDemandMarkup.js";

const highlighter = hljs.newInstance();
for (const [name, grammar] of Object.entries({
  "xml": xml,
  "bash": bash,
  "css": css,
  "markdown": markdown,
  "diff": diff,
  "graphql": graphql,
  "javascript": javascript,
  "json": json,
  "plaintext": plaintext,
  "python": python,
  // YAML can embed Ruby templates; keep that sublanguage eager as well.
  "ruby": ruby,
  "sql": sql,
  "yaml": yaml,
  "typescript": typescript,
})) highlighter.registerLanguage(name, grammar);

// Names and aliases from the remaining highlight.js/lib/common grammars. An unknown fence must not load the optional chunk.
// The compatibility test checks this inventory against the installed upstream bundle.
export const deferredFenceLanguages: ReadonlySet<string> = new Set([
  "c", "c#", "c++", "cc", "console", "cpp", "cs",
  "csharp", "cxx", "go", "golang", "h", "h++",
  "hh", "hpp", "hxx", "ini", "java", "jsp",
  "kotlin", "kt", "kts", "less", "lua", "mak", "make",
  "makefile", "mk", "mm", "obj-c", "obj-c++", "objc", "objective-c++",
  "objectivec", "perl", "php", "php-template", "pl", "pluto", "pm",
  "pycon", "python-repl", "r", "rs",
  "rust", "scss", "shell", "shellsession", "swift", "toml",
  "vb", "vbnet", "wasm",
]);

let extendedLoad: Promise<boolean> | undefined;

export function ensureExtendedHighlighting(): Promise<boolean> {
  return extendedLoad ??= import("./extendedCodeGrammars").then(({ grammars }) => {
    for (const [name, grammar] of Object.entries(grammars)) highlighter.registerLanguage(name, grammar);
    return true;
  }, () => false);
}

export function highlightFence(code: string, language: string): string | undefined {
  return language && highlighter.getLanguage(language)
    ? highlighter.highlight(code, { language }).value
    : undefined;
}

/** Keep the code node, controls and scroll position when optional grammars arrive. */
export function upgradeMarkdownCode(root: HTMLElement): () => void {
  const pending = [...root.querySelectorAll<HTMLElement>("code[data-highlight-language]")];
  if (!pending.length) return () => undefined;
  return upgradeWhenUnselected(root, pending, ensureExtendedHighlighting(), (node) => {
    const html = highlightFence(node.textContent ?? "", node.dataset.highlightLanguage ?? "");
    if (html !== undefined) node.innerHTML = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
    delete node.dataset.highlightLanguage;
  });
}

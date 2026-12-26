// Finds text a player would see that is written into code instead of packages/i18n.
import { parseAst } from 'vite';
import uz from '../src/messages/uz.ts';

const WORD = /\p{L}{2}/u;
/** Letters no English identifier has: Uzbek in either Latin alphabet, or Cyrillic. */
const LOCAL = /[ÖöĞğŞşÇçʻʼ‘]|\p{Script=Cyrillic}/u;
/** Where a player reads the value: DOM properties, calls, attributes and object keys. */
const PROPERTIES = new Set(['textContent', 'innerText', 'innerHTML', 'title', 'alt', 'placeholder', 'ariaLabel']);
const CALLS = new Set(['fillText', 'strokeText', 'append', 'prepend', 'alert', 'confirm', 'prompt']);
const ATTRIBUTES = new Set(['title', 'alt', 'placeholder', 'aria-label', 'label']);
const KEYS = new Set(['label', 'title', 'placeholder', 'tooltip']);
/** Expressions that pass their parts on as they are; a call or an index does not. */
const PASSES = new Set([
  'ConditionalExpression',
  'LogicalExpression',
  'BinaryExpression',
  'TemplateLiteral',
  'TSAsExpression',
  'TSNonNullExpression',
  'ParenthesizedExpression',
  'JSXExpressionContainer',
]);

// biome-ignore lint/suspicious/noExplicitAny: a syntax tree is walked generically
type Node = any;

const name = (n: Node): string => n?.name?.name ?? n?.name ?? n?.property?.name ?? n?.value ?? '';

/** Messages for developers: console.* and errors. */
const internal = (n: Node) =>
  (n.type === 'CallExpression' && n.callee.object?.name === 'console') ||
  (n.type === 'NewExpression' && name(n.callee).endsWith('Error'));

/** Is the child `key` of `node` something a player reads? */
function shows(node: Node, key: string, child: Node, shown: boolean): boolean {
  switch (node.type) {
    case 'AssignmentExpression':
      return key === 'right' && node.left.type === 'MemberExpression' && PROPERTIES.has(name(node.left));
    case 'CallExpression':
      if (key !== 'arguments') return false;
      if (name(node.callee) === 'setAttribute')
        return child === node.arguments[1] && ATTRIBUTES.has(node.arguments[0].value);
      return CALLS.has(name(node.callee));
    case 'JSXAttribute':
      return key === 'value' && ATTRIBUTES.has(name(node));
    case 'Property':
      return key === 'value' && KEYS.has(name(node.key));
    case 'ConditionalExpression':
      return shown && key !== 'test';
    default:
      return shown && PASSES.has(node.type);
  }
}

export function inCode(source: string): string[] {
  const found: string[] = [];
  const add = (text: string, shown: boolean) => {
    const words = text.replace(/<[^>]*>/g, ' ').trim();
    if (LOCAL.test(words) || (shown && WORD.test(words))) found.push(words);
  };
  const visit = (node: Node, shown: boolean) => {
    if (internal(node)) return;
    if (node.type === 'Literal' && typeof node.value === 'string') add(node.value, shown);
    if (node.type === 'TemplateElement') add(node.value.cooked ?? '', shown);
    if (node.type === 'JSXText') add(node.value, true);
    for (const [key, value] of Object.entries(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (typeof (child as Node)?.type === 'string') visit(child, shows(node, key, child, shown));
      }
    }
  };
  visit(parseAst(source, { lang: 'tsx' }), false);
  return found;
}

const HTML_ATTRIBUTES = {
  title: 'data-i18n-title',
  'aria-label': 'data-i18n-label',
  alt: 'data-i18n-alt',
  placeholder: 'data-i18n-placeholder',
  'data-failed': 'data-i18n-failed',
};
/** The source text of a key as it shows on the page: without the backticks. */
const shownText = (key: string | undefined) => (uz as Record<string, string>)[key ?? '']?.replaceAll('`', '');

export function inHtml(source: string): string[] {
  const found: string[] = [];
  const body = source.replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>/g, '');
  for (const [, tag, attrs, after] of body.matchAll(/<(\/?[a-z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>([^<]*)/gi)) {
    const value = (attribute: string) => {
      const m = new RegExp(`(?:^|\\s)${attribute}=(?:"([^"]*)"|'([^']*)')`).exec(attrs);
      return m?.[1] ?? m?.[2];
    };
    const check = (text: string | undefined, key: string | undefined) => {
      // Text in a keyed element is what shows before the script runs: it must be the Uzbek source.
      if (text && WORD.test(text) && shownText(key) !== text) found.push(text);
    };
    check(after.trim(), value('data-i18n'));
    for (const [attribute, keyed] of Object.entries(HTML_ATTRIBUTES)) check(value(attribute), value(keyed));
    if (tag.toLowerCase() === 'input') check(value('value'), undefined);
  }
  return found;
}

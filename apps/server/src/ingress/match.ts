import {
  fieldPredicatesSchema,
  matchBodySchema,
  type FieldPredicate,
  type MatchBody,
} from "@mockrathon/shared";

const STATIC_KINDS = new Set(["empty", "json", "xml", "text", "binary"]);

export type Matchable = {
  id: string;
  method: string;
  path_template: string;
  priority: number;
  updated_at: number;
  body_kind: string;
  response_mode: string;
  match_query_json?: string | null;
  match_headers_json?: string | null;
  match_body_json?: string | null;
};

export type IncomingMatch = {
  query: Readonly<Record<string, string | string[] | undefined>>;
  headers: Readonly<Record<string, string | string[] | undefined>>;
  bodyText: string;
  bodyTruncated: boolean;
};

export function pathMatches(template: string, requestPath: string): boolean {
  const templateSegments = segments(template);
  const requestSegments = segments(requestPath);
  const wildcard = templateSegments.at(-1) === "*";
  const head = wildcard ? templateSegments.slice(0, -1) : templateSegments;
  if (wildcard) {
    if (requestSegments.length <= head.length) {
      return false;
    }
  } else if (requestSegments.length !== head.length) {
    return false;
  }
  for (let index = 0; index < head.length; index += 1) {
    const expected = head[index];
    const actual = requestSegments[index];
    if (expected.startsWith(":")) {
      if (actual.length === 0) {
        return false;
      }
      continue;
    }
    if (expected !== actual) {
      return false;
    }
  }
  return true;
}

export function staticSegmentCount(template: string): number {
  return segments(template).filter(
    (segment) => segment !== "*" && !segment.startsWith(":"),
  ).length;
}

export function pickMock<T extends Matchable>(
  mocks: T[],
  method: string,
  requestPath: string,
  incoming?: IncomingMatch,
): T | undefined {
  const requestMethod = method.toUpperCase();
  const ranked: { mock: T; predicates: number }[] = [];
  for (const mock of mocks) {
    if (
      !servable(mock) ||
      (mock.method !== "*" && mock.method !== requestMethod) ||
      !pathMatches(mock.path_template, requestPath)
    ) {
      continue;
    }
    const query = readPredicates(mock.match_query_json);
    const headers = readPredicates(mock.match_headers_json);
    const body = readBody(mock.match_body_json);
    if (query === undefined || headers === undefined || body === undefined) {
      continue;
    }
    const predicates = query.length + headers.length + (body === null ? 0 : 1);
    if (predicates > 0 && incoming === undefined) {
      continue;
    }
    if (incoming !== undefined) {
      if (!fieldsMatch(query, incoming.query, false)) {
        continue;
      }
      if (!fieldsMatch(headers, incoming.headers, true)) {
        continue;
      }
      if (!bodyMatches(body, incoming)) {
        continue;
      }
    }
    ranked.push({ mock, predicates });
  }
  ranked.sort((left, right) => {
    const byStatic =
      staticSegmentCount(right.mock.path_template) -
      staticSegmentCount(left.mock.path_template);
    if (byStatic !== 0) {
      return byStatic;
    }
    if (left.mock.priority !== right.mock.priority) {
      return right.mock.priority - left.mock.priority;
    }
    if (left.predicates !== right.predicates) {
      return right.predicates - left.predicates;
    }
    if (left.mock.updated_at !== right.mock.updated_at) {
      return right.mock.updated_at - left.mock.updated_at;
    }
    if (left.mock.id === right.mock.id) {
      return 0;
    }
    return left.mock.id < right.mock.id ? -1 : 1;
  });
  return ranked[0]?.mock;
}

export function pathParams(template: string, requestPath: string): Record<string, string> {
  const templateSegments = segments(template);
  const requestSegments = segments(requestPath);
  const params: Record<string, string> = {};
  for (let index = 0; index < templateSegments.length; index += 1) {
    const expected = templateSegments[index];
    if (expected === "*") {
      break;
    }
    if (expected.startsWith(":")) {
      params[expected.slice(1)] = requestSegments[index] ?? "";
    }
  }
  return params;
}

function servable(mock: Matchable): boolean {
  if (mock.response_mode === "script") {
    return true;
  }
  return mock.response_mode === "static" && STATIC_KINDS.has(mock.body_kind);
}

export function parseIngressPath(
  rawUrl: string,
): { slug: string; path: string } | null {
  let pathname: string;
  try {
    pathname = new URL(rawUrl, "http://127.0.0.1").pathname;
  } catch {
    return null;
  }
  const parts = pathname.split("/");
  if (parts[0] !== "" || parts[1] !== "p" || parts[2] === undefined || parts[2] === "") {
    return null;
  }
  if (parts.length > 3 && parts[parts.length - 1] === "") {
    parts.pop();
  }
  let slug: string;
  let rest: string[];
  try {
    slug = decodeURIComponent(parts[2]);
    rest = parts.slice(3).map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
  if (rest.some((part) => part.length === 0)) {
    return null;
  }
  return { slug, path: rest.length === 0 ? "/" : `/${rest.join("/")}` };
}

function readPredicates(text: string | null | undefined): FieldPredicate[] | undefined {
  if (text === null || text === undefined || text === "") {
    return [];
  }
  try {
    const parsed = fieldPredicatesSchema.safeParse(JSON.parse(text) as unknown);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function readBody(text: string | null | undefined): MatchBody | null | undefined {
  if (text === null || text === undefined || text === "") {
    return null;
  }
  try {
    const parsed = matchBodySchema.safeParse(JSON.parse(text) as unknown);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function fieldsMatch(
  predicates: FieldPredicate[],
  bag: Readonly<Record<string, string | string[] | undefined>>,
  caseInsensitive: boolean,
): boolean {
  for (const predicate of predicates) {
    const values = lookup(bag, predicate.name, caseInsensitive);
    if (predicate.op === "exists") {
      if (values === undefined) {
        return false;
      }
      continue;
    }
    if (predicate.op === "absent") {
      if (values !== undefined) {
        return false;
      }
      continue;
    }
    if (values === undefined || predicate.value === undefined) {
      return false;
    }
    const expected = predicate.value;
    if (predicate.op === "eq" && !values.some((value) => value === expected)) {
      return false;
    }
    if (predicate.op === "contains" && !values.some((value) => value.includes(expected))) {
      return false;
    }
  }
  return true;
}

function bodyMatches(predicate: MatchBody | null, incoming: IncomingMatch): boolean {
  if (predicate === null) {
    return true;
  }
  if (incoming.bodyTruncated) {
    return false;
  }
  if (predicate.type === "raw") {
    return incoming.bodyText === predicate.match;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(incoming.bodyText) as unknown;
  } catch {
    return false;
  }
  return partialEqual(predicate.match, parsed);
}

function lookup(
  bag: Readonly<Record<string, string | string[] | undefined>>,
  name: string,
  caseInsensitive: boolean,
): string[] | undefined {
  const wanted = caseInsensitive ? name.toLowerCase() : name;
  for (const [key, value] of Object.entries(bag)) {
    if (value === undefined) {
      continue;
    }
    const actual = caseInsensitive ? key.toLowerCase() : key;
    if (actual === wanted) {
      return Array.isArray(value) ? value : [value];
    }
  }
  return undefined;
}

function partialEqual(expected: unknown, actual: unknown): boolean {
  if (isRecord(expected)) {
    if (!isRecord(actual)) {
      return false;
    }
    for (const [key, value] of Object.entries(expected)) {
      if (!Object.hasOwn(actual, key) || !partialEqual(value, actual[key])) {
        return false;
      }
    }
    return true;
  }
  return exactEqual(expected, actual);
}

function exactEqual(left: unknown, right: unknown): boolean {
  if (isRecord(left) || isRecord(right)) {
    if (!isRecord(left) || !isRecord(right)) {
      return false;
    }
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) {
      return false;
    }
    return keys.every((key) => Object.hasOwn(right, key) && exactEqual(left[key], right[key]));
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => exactEqual(item, right[index]));
  }
  return left === right;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function bagOf(value: unknown): Record<string, string | string[]> {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const bag: Record<string, string | string[]> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string") {
      bag[key] = item;
    } else if (Array.isArray(item) && item.every((part) => typeof part === "string")) {
      bag[key] = item as string[];
    }
  }
  return bag;
}

function segments(path: string): string[] {
  if (path === "/") {
    return [];
  }
  return path.slice(1).split("/");
}

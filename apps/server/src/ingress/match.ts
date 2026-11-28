export type Matchable = {
  id: string;
  method: string;
  path_template: string;
  priority: number;
  updated_at: number;
  body_kind: string;
  response_mode: string;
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
): T | undefined {
  const requestMethod = method.toUpperCase();
  const matches = mocks.filter(
    (mock) =>
      mock.body_kind === "json" &&
      mock.response_mode === "static" &&
      (mock.method === "*" || mock.method === requestMethod) &&
      pathMatches(mock.path_template, requestPath),
  );
  matches.sort((left, right) => {
    const byStatic =
      staticSegmentCount(right.path_template) -
      staticSegmentCount(left.path_template);
    if (byStatic !== 0) {
      return byStatic;
    }
    if (left.priority !== right.priority) {
      return right.priority - left.priority;
    }
    if (left.updated_at !== right.updated_at) {
      return right.updated_at - left.updated_at;
    }
    return left.id < right.id ? -1 : 1;
  });
  return matches[0];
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

function segments(path: string): string[] {
  if (path === "/") {
    return [];
  }
  return path.slice(1).split("/");
}

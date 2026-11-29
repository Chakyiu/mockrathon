import path from "node:path";

export type RuntimeOptions = {
  logger?: boolean;
  dataDir?: string;
  ingressUrl?: string;
};

export function resolveRuntime(input: boolean | RuntimeOptions = false): {
  logger: boolean;
  dataDir: string;
} {
  const options = typeof input === "boolean" ? { logger: input } : input;
  const configured = options.dataDir ?? process.env.MOCKRATHON_DATA_DIR;
  return {
    logger: options.logger ?? false,
    dataDir: configured !== undefined && configured !== "" ? configured : "/data",
  };
}

export function projectAssetDir(dataDir: string, projectId: string): string {
  return contained(path.resolve(dataDir, "assets"), projectId);
}

export function assetFile(dataDir: string, projectId: string, assetId: string): string {
  return contained(projectAssetDir(dataDir, projectId), assetId);
}

function contained(root: string, name: string): string {
  if (name.includes("/") || name.includes("\\") || name === ".." || name === ".") {
    throw new Error("asset path escapes data dir");
  }
  const resolvedRoot = path.resolve(root);
  const file = path.resolve(resolvedRoot, name);
  const relative = path.relative(resolvedRoot, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("asset path escapes data dir");
  }
  return file;
}

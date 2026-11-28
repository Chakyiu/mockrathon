import { isPostgresUrl } from "@mockrathon/db";

const SWITCHABLE_SQLITE_URL = "sqlite:///data/mockrathon.db";

// Compose keeps DATABASE_URL on the SQLite file. The postgres profile is the
// resolvable POSTGRES_HOST, and that replaces only the default URL.
export function selectDatabaseUrl(input: {
  configured: string | undefined;
  sqliteFallback: string;
  postgresHost: string | undefined;
  postgresUser: string | undefined;
  postgresPassword: string | undefined;
  postgresDatabase: string | undefined;
  postgresHostResolves: boolean;
}): string {
  const configured = input.configured?.trim() ?? "";
  if (isPostgresUrl(configured)) {
    return configured;
  }
  if (
    input.postgresHostResolves &&
    input.postgresHost !== undefined &&
    input.postgresHost !== "" &&
    (configured === "" || configured === SWITCHABLE_SQLITE_URL)
  ) {
    const user = encodeURIComponent(valueOr(input.postgresUser, "mockrathon"));
    const password = encodeURIComponent(valueOr(input.postgresPassword, "mockrathon"));
    const database = encodeURIComponent(valueOr(input.postgresDatabase, "mockrathon"));
    return `postgres://${user}:${password}@${input.postgresHost}:5432/${database}`;
  }
  return configured === "" ? input.sqliteFallback : configured;
}

function valueOr(value: string | undefined, fallback: string): string {
  return value === undefined || value === "" ? fallback : value;
}

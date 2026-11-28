export interface AssetsTable {
  id: string;
  project_id: string;
  filename: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  storage_key: string;
  created_at: number;
}

export interface FoldersTable {
  id: string;
  project_id: string;
  parent_id: string | null;
  name: string;
  position: number;
  created_at: number;
  updated_at: number;
}

export interface ProjectsTable {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  settings_json: string;
  created_at: number;
  updated_at: number;
}

export interface AuthProfilesTable {
  id: string;
  project_id: string;
  mock_id: string | null;
  name: string;
  kind: string;
  config_json: string;
  created_at: number;
  updated_at: number;
}

export interface OauthClientsTable {
  id: string;
  project_id: string;
  client_id: string;
  client_secret_hash: string;
  redirect_uris_json: string;
  created_at: number;
}

export interface OauthCodesTable {
  code_hash: string;
  project_id: string;
  client_id: string;
  redirect_uri: string;
  scope: string;
  code_challenge: string | null;
  code_challenge_method: string | null;
  expires_at: number;
  consumed_at: number | null;
}

export interface RequestLogsTable {
  id: string;
  project_id: string;
  mock_id: string | null;
  received_at: number;
  method: string;
  path: string;
  query_json: string | null;
  headers_json: string | null;
  body_preview: string | null;
  body_truncated: number;
  auth_result: string;
  matched: number;
  response_status: number | null;
  duration_ms: number;
  script_error: string | null;
}

export interface SettingsTable {
  key: string;
  value_json: string;
  updated_at: number;
}

export interface MocksTable {
  id: string;
  project_id: string;
  folder_id: string | null;
  name: string;
  enabled: number;
  method: string;
  path_template: string;
  priority: number;
  match_query_json: string | null;
  match_headers_json: string | null;
  match_body_json: string | null;
  delay_ms: number;
  response_status: number;
  response_headers_json: string;
  body_kind: string;
  body_text: string | null;
  asset_id: string | null;
  response_mode: string;
  script_source: string | null;
  auth_mode: string;
  auth_profile_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface Schema {
  assets: AssetsTable;
  auth_profiles: AuthProfilesTable;
  folders: FoldersTable;
  mocks: MocksTable;
  oauth_clients: OauthClientsTable;
  oauth_codes: OauthCodesTable;
  projects: ProjectsTable;
  request_logs: RequestLogsTable;
  settings: SettingsTable;
}

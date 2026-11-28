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

export interface ProjectsTable {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  settings_json: string;
  created_at: number;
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
  projects: ProjectsTable;
  mocks: MocksTable;
}

import { AUTH_KINDS } from "@mockrathon/shared";
import { kindLabel, type AuthState } from "../model";

export function AuthFields({
  auth,
  onChange,
  allowInherit,
  idPrefix,
}: {
  auth: AuthState;
  onChange: (auth: AuthState) => void;
  allowInherit: boolean;
  idPrefix: string;
}) {
  const set = (patch: Partial<AuthState>) => onChange({ ...auth, ...patch });
  return (
    <div className="stack">
      <label htmlFor={`${idPrefix}-mode`}>
        Mode
        <select
          id={`${idPrefix}-mode`}
          value={auth.mode}
          onChange={(event) => set({ mode: event.target.value as AuthState["mode"] })}
        >
          {allowInherit && <option value="inherit">Inherit workspace default</option>}
          {AUTH_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kindLabel(kind)}
            </option>
          ))}
        </select>
      </label>
      <p className="help">{help(auth.mode)}</p>
      {(auth.mode === "basic" || auth.mode === "digest") && (
        <>
          {auth.mode === "digest" && (
            <label htmlFor={`${idPrefix}-realm`}>
              Realm
              <input
                id={`${idPrefix}-realm`}
                value={auth.realm}
                onChange={(event) => set({ realm: event.target.value })}
              />
            </label>
          )}
          <label htmlFor={`${idPrefix}-user`}>
            Username
            <input
              id={`${idPrefix}-user`}
              value={auth.username}
              onChange={(event) => set({ username: event.target.value })}
            />
          </label>
          <label htmlFor={`${idPrefix}-pass`}>
            Password
            <input
              id={`${idPrefix}-pass`}
              type="text"
              value={auth.password}
              autoComplete="off"
              onChange={(event) => set({ password: event.target.value })}
            />
          </label>
        </>
      )}
      {auth.mode === "bearer" && (
        <label htmlFor={`${idPrefix}-token`}>
          Token
          <input
            id={`${idPrefix}-token`}
            value={auth.token}
            autoComplete="off"
            onChange={(event) => set({ token: event.target.value })}
          />
        </label>
      )}
      {auth.mode === "jwt" && (
        <>
          <label htmlFor={`${idPrefix}-secret`}>
            Secret
            <input
              id={`${idPrefix}-secret`}
              value={auth.secret}
              autoComplete="off"
              onChange={(event) => set({ secret: event.target.value })}
            />
          </label>
          <label htmlFor={`${idPrefix}-iss`}>
            Issuer
            <input id={`${idPrefix}-iss`} value={auth.iss} onChange={(event) => set({ iss: event.target.value })} />
          </label>
          <label htmlFor={`${idPrefix}-aud`}>
            Audience
            <input id={`${idPrefix}-aud`} value={auth.aud} onChange={(event) => set({ aud: event.target.value })} />
          </label>
        </>
      )}
      {auth.mode === "api_key" && (
        <>
          <label htmlFor={`${idPrefix}-in`}>
            In
            <select
              id={`${idPrefix}-in`}
              value={auth.apiIn}
              onChange={(event) => set({ apiIn: event.target.value === "query" ? "query" : "header" })}
            >
              <option value="header">Header</option>
              <option value="query">Query</option>
            </select>
          </label>
          <label htmlFor={`${idPrefix}-name`}>
            Parameter name
            <input
              id={`${idPrefix}-name`}
              value={auth.apiName}
              onChange={(event) => set({ apiName: event.target.value })}
            />
          </label>
          <label htmlFor={`${idPrefix}-key`}>
            Expected value
            <input
              id={`${idPrefix}-key`}
              value={auth.apiKey}
              autoComplete="off"
              onChange={(event) => set({ apiKey: event.target.value })}
            />
          </label>
        </>
      )}
      {auth.mode === "oauth2" && (
        <>
          <label htmlFor={`${idPrefix}-osecret`}>
            Secret
            <input
              id={`${idPrefix}-osecret`}
              value={auth.secret}
              autoComplete="off"
              onChange={(event) => set({ secret: event.target.value })}
            />
          </label>
          <label htmlFor={`${idPrefix}-scopes`}>
            Required scopes
            <input
              id={`${idPrefix}-scopes`}
              value={auth.scopes}
              onChange={(event) => set({ scopes: event.target.value })}
            />
          </label>
          <p className="help">Separate scopes with spaces. Callers must present a token from this workspace’s token endpoint.</p>
        </>
      )}
      {(auth.mode === "custom_header" || auth.mode === "signature") && (
        <>
          <label htmlFor={`${idPrefix}-hname`}>
            Header name
            <input
              id={`${idPrefix}-hname`}
              value={auth.headerName}
              onChange={(event) => set({ headerName: event.target.value })}
            />
          </label>
          {auth.mode === "custom_header" ? (
            <label htmlFor={`${idPrefix}-hvalue`}>
              Value equals
              <input
                id={`${idPrefix}-hvalue`}
                value={auth.headerValue}
                onChange={(event) => set({ headerValue: event.target.value })}
              />
            </label>
          ) : (
            <label htmlFor={`${idPrefix}-hsecret`}>
              Secret
              <input
                id={`${idPrefix}-hsecret`}
                value={auth.secret}
                autoComplete="off"
                onChange={(event) => set({ secret: event.target.value })}
              />
            </label>
          )}
        </>
      )}
    </div>
  );
}

function help(mode: AuthState["mode"]): string {
  switch (mode) {
    case "inherit":
      return "Uses the workspace default profile.";
    case "none":
      return "Callers are not checked.";
    case "basic":
      return "Callers send this username and password.";
    case "bearer":
      return "Callers send this exact token.";
    case "jwt":
      return "HS256. The secret checks the token and mints a sample.";
    case "api_key":
      return "Callers send this key in the named header or query parameter.";
    case "oauth2":
      return "Callers must present a token from this workspace’s token endpoint.";
    case "digest":
      return "RFC 2617 digest, qop=auth.";
    case "custom_header":
      return "Every listed header must match exactly.";
    case "signature":
      return "HMAC-SHA256 over the method, path, and body.";
    default:
      return "";
  }
}

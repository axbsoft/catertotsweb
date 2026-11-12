// One place for talking to the API.
//
// The API lives on the same domain as the site (/api/...), so the default is a
// relative path and nothing needs configuring. REACT_APP_BACKEND_URL is honoured
// when set — the preview environment serves the backend from another origin.
const ORIGIN = process.env.REACT_APP_BACKEND_URL || "";
const TOKEN_KEY = "ct_staff_session";

// Kept for the browser tab only: closing the tab signs the staff member out.
export const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; } };
export const setToken = (t) => { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } };

export async function api(path, { method = "GET", body, auth = false } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) headers.Authorization = `Bearer ${getToken()}`;
  let res;
  try {
    res = await fetch(`${ORIGIN}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    const err = new Error("We couldn't reach the server. Check your connection and try again.");
    err.status = 0;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.detail === "string" ? data.detail : "Something went wrong. Please try again.");
    err.status = res.status;
    throw err;
  }
  return data;
}

// Uploaded images are served by the API; the built-in ones are static files.
export const mediaUrl = (src) => (src && src.startsWith("/api/") ? `${ORIGIN}${src}` : src || "");

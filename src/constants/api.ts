export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL?.trim() ||
    (import.meta.env.DEV ? "http://localhost:3000" : "https://server-one-xi-16.vercel.app"))
    .replace(/\/+$/, "");
export const ETTS_API_BASE_URL =
  (import.meta.env.VITE_ETTS_API_BASE_URL?.trim() || API_BASE_URL).replace(/\/+$/, "");
// Podcasts exist only in server/. A legacy cloud API setting must not send
// local development requests to an older backend that lacks this route.
export const PODCAST_API_BASE_URL =
  (import.meta.env.VITE_PODCAST_API_BASE_URL?.trim() ||
    (import.meta.env.DEV ? "http://localhost:3000" : API_BASE_URL))
    .replace(/\/+$/, "");
export const VERSION_API_URL = `${API_BASE_URL}/api/version`;
export const OIKID_BOOKING_RECORDS_PATH = "/api/oikid/booking-records";

export const ETTS_PATH = "/api/etts";
export const FETCH_URL_PATH = "/api/fetch-url";
export const SPEAKING_PREPARE_PATH = "/api/speaking/prepare";
export const REALTIME_SESSION_PATH = "/api/openai/realtime-session";

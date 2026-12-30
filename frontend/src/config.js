// ExamNova frontend configuration.
// Override the API location with VITE_API_URL in a frontend/.env file.
export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const TOKEN_KEY = "examnova_token";

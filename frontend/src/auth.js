import { API_BASE_URL } from "./api";

const TOKEN_KEY = "examnova_token";

export async function loginUser(username, password) {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ username, password }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.detail || "Login failed. Please check your credentials."
    );
  }

  if (!data.access_token || !data.user) {
    throw new Error("Invalid login response from server.");
  }

  sessionStorage.setItem(TOKEN_KEY, data.access_token);
  return data.user;
}

export async function registerUser(payload) {
  const response = await fetch(`${API_BASE_URL}/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.detail || "Unable to create account. Please check your details."
    );
  }

  if (!data.access_token || !data.user) {
    throw new Error("Invalid registration response from server.");
  }

  sessionStorage.setItem(TOKEN_KEY, data.access_token);
  return data.user;
}

export async function getCurrentUser() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return null;

  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    method: "GET",
    headers: {
      "X-ExamNova-Token": token,
    },
  });

  if (!response.ok) {
    sessionStorage.removeItem(TOKEN_KEY);
    return null;
  }

  return response.json();
}

export function logoutUser() {
  sessionStorage.removeItem(TOKEN_KEY);
}

export function isAuthenticated() {
  return Boolean(sessionStorage.getItem(TOKEN_KEY));
}

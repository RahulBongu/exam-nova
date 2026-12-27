import { API_BASE_URL, TOKEN_KEY } from "./config";

const PORTAL_KEY = "examnova_portal";

// ==========================================
// 1. LOGIN USER (role-scoped portal check)
// ==========================================

export async function loginUser(username, password, portal = null) {
    const payload = { username, password };
    if (portal === "admin" || portal === "student") {
        payload.portal = portal;
    }

    const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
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
    sessionStorage.setItem(
        PORTAL_KEY,
        data.user.role === "STUDENT" ? "student" : "admin"
    );

    return data.user;
}

// ==========================================
// 2. GET CURRENT LOGGED-IN USER
// ==========================================

export async function getCurrentUser() {
    const token = sessionStorage.getItem(TOKEN_KEY);

    if (!token) {
        return null;
    }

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

    const data = await response.json();

    if (data?.role) {
        sessionStorage.setItem(
            PORTAL_KEY,
            data.role === "STUDENT" ? "student" : "admin"
        );
    }

    // Backend returns the user directly, not inside data.user.
    return data;
}

// ==========================================
// 3. LOGOUT USER
// ==========================================

export function getLastPortal() {
    const portal = sessionStorage.getItem(PORTAL_KEY);
    return portal === "student" || portal === "admin" ? portal : null;
}

export function logoutUser() {
    sessionStorage.removeItem(TOKEN_KEY);
}

// ==========================================
// 4. CHECK LOGIN STATUS
// ==========================================

export function isAuthenticated() {
    return Boolean(sessionStorage.getItem(TOKEN_KEY));
}

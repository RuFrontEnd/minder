import axios from "axios";

// Ensure axios defaults are set correctly before any requests
const initializeAxios = () => {
  axios.defaults.baseURL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
  axios.defaults.withCredentials = true; // Enable cookies to be sent with requests
};

// Initialize on module load
if (typeof window !== "undefined") {
  initializeAxios();
}

const register = async (
  _email: string,
  _password: string,
  _firstName?: string,
  _lastName?: string
) => {
  return axios.post("/auth/register", {
    email: _email,
    password: _password,
    firstName: _firstName,
    lastName: _lastName,
  });
};

const login = async (_email: string, _password: string) => {
  return axios.post("/auth/login", {
    email: _email,
    password: _password,
  });
};

const requestPasswordReset = async (email: string) => {
  return axios.post("/auth/forgot-password", { email });
};

const resetPassword = async (token: string, newPassword: string) => {
  return axios.post("/auth/reset-password", { token, newPassword });
};

const logout = async () => {
  return axios.post("/auth/logout");
};

const validateToken = async () => {
  return axios.post("/auth/validateToken");
};

const getCurrentUser = async () => {
  return axios.get("/auth/me");
};

const createAvatarUploadUrl = async (
  contentType: string,
  fileSize: number
) => {
  return axios.post<{
    uploadUrl: string;
    avatarKey: string;
  }>("/auth/me/avatar/upload-url", {
    contentType,
    fileSize,
  });
};

const updateAvatar = async (avatarUrl: string | null) => {
  return axios.put("/auth/me/avatar", { avatarUrl });
};

const refresh = async () => {
  return axios.post("/auth/refresh");
};

let refreshPromise: Promise<unknown> | null = null;

axios.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const requestUrl = originalRequest?.url || "";
    const isAuthRequest =
      requestUrl.endsWith("/auth/login") ||
      requestUrl.endsWith("/auth/register") ||
      requestUrl.endsWith("/auth/forgot-password") ||
      requestUrl.endsWith("/auth/reset-password") ||
      requestUrl.endsWith("/auth/refresh");

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      isAuthRequest
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;
    if (!refreshPromise) {
      refreshPromise = refresh().finally(() => {
        refreshPromise = null;
      });
    }

    try {
      await refreshPromise;
      return axios(originalRequest);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  }
);

export {
  register,
  login,
  requestPasswordReset,
  resetPassword,
  logout,
  validateToken,
  getCurrentUser,
  createAvatarUploadUrl,
  updateAvatar,
  refresh,
};

import axios from 'axios';

// in prod we hit the same origin so the cookie stays first-party
// (mobile safari blocks third-party cookies, breaks login)
const API_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://localhost:5000/api/v1' : '/api/v1');

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

// auth
export const registerUser = (data) => api.post('/auth/register', data);
export const loginUser = (data) => api.post('/auth/login', data);
export const logoutUser = () => api.post('/auth/logout');
export const getMe = () => api.get('/auth/me');

// onboarding
export const submitOnboarding = (data) => api.post('/onboarding/submit', data);
export const getOnboardingStatus = () => api.get('/onboarding/status');

// budget
export const calculateBudget = () => api.get('/budget/calculate');
export const getBudgetSnapshot = (month) => api.get(`/budget/snapshot/${month}`);
export const saveBudgetSnapshot = (data) => api.post('/budget/snapshot', data);

// savings
export const getSavingsOverview = () => api.get('/savings/overview');
export const getSavingsHistory = () => api.get('/savings/history');
export const updateSavings = (data) => api.post('/savings/update', data);

// investments
export const getRecommendation = (params) => api.get('/investments/recommendation', { params });
export const getPerformance = (data) => api.post('/investments/performance', data);
export const getComparison = (params) => api.get('/investments/comparison', { params });
export const getRegimeAllocations = () => api.get('/investments/regime-allocations');
export const getSecurities = (params) => api.get('/investments/securities', { params });
export const getRiskMetrics = (params) => api.get('/investments/risk-metrics', { params });
export const getRecommendationForDate = (params) => api.get('/investments/recommend-for-date', { params });

// profile
export const getProfile = () => api.get('/profile');
export const updateProfile = (data) => api.put('/profile/update', data);

export default api;

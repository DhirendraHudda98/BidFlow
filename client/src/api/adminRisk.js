import apiClient from './client';

export const adminRiskApi = {
  listFlags: (params) => apiClient.get('/admin/risk', { params }).then((r) => r.data),
  getFlag: (id) => apiClient.get(`/admin/risk/${id}`).then((r) => r.data),
  reviewFlag: (id, payload) =>
    apiClient.post(`/admin/risk/${id}/review`, payload).then((r) => r.data),
  getRules: () => apiClient.get('/admin/risk/rules').then((r) => r.data),
  updateRules: (payload) => apiClient.patch('/admin/risk/rules', payload).then((r) => r.data),
  backtestRules: (payload = {}) =>
    apiClient.post('/admin/risk/backtest', payload).then((r) => r.data),
};

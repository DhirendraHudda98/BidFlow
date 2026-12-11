import apiClient from './client';

export const adminFoundationApi = {
  getMe: () => apiClient.get('/admin/me').then((r) => r.data),
  listApprovals: (status = 'pending') =>
    apiClient.get('/admin/approvals', { params: { status } }).then((r) => r.data),
  createApproval: (payload) => apiClient.post('/admin/approvals', payload).then((r) => r.data),
  decideApproval: (id, payload) =>
    apiClient.post(`/admin/approvals/${id}/decide`, payload).then((r) => r.data),
  getOverview: (action) =>
    apiClient.get('/admin/overview', { params: action ? { action } : {} }).then((r) => r.data),
  getTrends: (range = '30d', compare = false) =>
    apiClient.get('/admin/trends', { params: { range, compare } }).then((r) => r.data),
  rebuildStats: (days = 30) =>
    apiClient.post('/admin/stats/rebuild', { days }).then((r) => r.data),
};

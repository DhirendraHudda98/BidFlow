import apiClient from './client';

export const adminReportsApi = {
  listReports: (params) => apiClient.get('/admin/reports', { params }).then((r) => r.data),
  getReport: (id) => apiClient.get(`/admin/reports/${id}`).then((r) => r.data),
  claimReport: (id) => apiClient.post(`/admin/reports/${id}/claim`).then((r) => r.data),
  resolveReport: (id, payload) =>
    apiClient.post(`/admin/reports/${id}/resolve`, payload).then((r) => r.data),
};

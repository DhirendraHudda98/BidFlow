import apiClient from './client';

export const adminSystemApi = {
  getHealth: () => apiClient.get('/admin/system/health').then((r) => r.data),
  controlQueue: (action, payload = {}) =>
    apiClient.post(`/admin/system/queues/${action}`, payload).then((r) => r.data),
  runConsistency: () => apiClient.post('/admin/system/consistency').then((r) => r.data),
  fixConsistency: (payload) =>
    apiClient.post('/admin/system/consistency/fix', payload).then((r) => r.data),

  listAudit: (params) => apiClient.get('/admin/audit', { params }).then((r) => r.data),

  listExports: () => apiClient.get('/admin/exports').then((r) => r.data),
  createExport: (payload) => apiClient.post('/admin/exports', payload).then((r) => r.data),
};

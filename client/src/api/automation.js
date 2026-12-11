import apiClient from './client';

export const automationApi = {
  getStatus: () => apiClient.get('/automation/status').then((r) => r.data),
  getTemplateCsvUrl: (category) =>
    `/api/automation/templates/${encodeURIComponent(category || 'Other')}/csv`,
  uploadImport: ({ file, rows, source, mapping, options }) => {
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      if (source) fd.append('source', source);
      if (mapping) fd.append('mapping', JSON.stringify(mapping));
      if (options) fd.append('options', JSON.stringify(options));
      return apiClient
        .post('/automation/imports', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        .then((r) => r.data);
    }
    return apiClient
      .post('/automation/imports', { rows, source: source || 'json', mapping, options })
      .then((r) => r.data);
  },
  listImports: (params) => apiClient.get('/automation/imports', { params }).then((r) => r.data),
  getImport: (id) => apiClient.get(`/automation/imports/${id}`).then((r) => r.data),
  listRows: (id, params) =>
    apiClient.get(`/automation/imports/${id}/rows`, { params }).then((r) => r.data),
  updateRow: (batchId, rowId, raw) =>
    apiClient.patch(`/automation/imports/${batchId}/rows/${rowId}`, { raw }).then((r) => r.data),
  revalidate: (batchId, payload) =>
    apiClient.post(`/automation/imports/${batchId}/validate`, payload).then((r) => r.data),
  processBatch: (batchId) =>
    apiClient.post(`/automation/imports/${batchId}/process`).then((r) => r.data),
  rollbackBatch: (batchId) =>
    apiClient.post(`/automation/imports/${batchId}/rollback`).then((r) => r.data),
  getErrorsCsvUrl: (batchId) => `/api/automation/imports/${batchId}/errors.csv`,

  // Staff & Admin
  listHeld: (params) =>
    apiClient.get('/staff/automation/held', { params }).then((r) => r.data),
  decideHeld: (payload) =>
    apiClient.post('/staff/automation/held/decide', payload).then((r) => r.data),
  getAnalytics: () => apiClient.get('/staff/automation/analytics').then((r) => r.data),
  setSellerTier: (sellerId, payload) =>
    apiClient.post(`/admin/automation/sellers/${sellerId}/tier`, payload).then((r) => r.data),
  pauseSeller: (sellerId, payload) =>
    apiClient.post(`/admin/automation/sellers/${sellerId}/pause`, payload).then((r) => r.data),
  toggleKillSwitch: (payload) =>
    apiClient.post('/admin/automation/kill-switch', payload).then((r) => r.data),

  // Schedules
  listSchedules: () => apiClient.get('/automation/schedules').then((r) => r.data),
  createSchedule: (payload) => apiClient.post('/automation/schedules', payload).then((r) => r.data),
  updateSchedule: (id, payload) =>
    apiClient.patch(`/automation/schedules/${id}`, payload).then((r) => r.data),
  getScheduleQueue: (id) =>
    apiClient.get(`/automation/schedules/${id}/queue`).then((r) => r.data),
  reorderScheduleQueue: (id, auctionIds) =>
    apiClient.post(`/automation/schedules/${id}/reorder`, { auctionIds }).then((r) => r.data),
  previewSchedule: (id, count = 6) =>
    apiClient.get(`/automation/schedules/${id}/preview`, { params: { count } }).then((r) => r.data),
  runScheduleNow: (id) =>
    apiClient.post(`/automation/schedules/${id}/run-now`).then((r) => r.data),

  // API Keys & Webhooks
  listApiKeys: () => apiClient.get('/automation/keys').then((r) => r.data),
  createApiKey: (payload) => apiClient.post('/automation/keys', payload).then((r) => r.data),
  revokeApiKey: (id) => apiClient.delete(`/automation/keys/${id}`).then((r) => r.data),
  listWebhooks: () => apiClient.get('/automation/webhooks').then((r) => r.data),
  createWebhook: (payload) => apiClient.post('/automation/webhooks', payload).then((r) => r.data),
  deleteWebhook: (id) => apiClient.delete(`/automation/webhooks/${id}`).then((r) => r.data),
  testWebhook: (id) => apiClient.post(`/automation/webhooks/${id}/test`).then((r) => r.data),
};

import apiClient from './client';

export const aiApi = {
  getQuota: () => apiClient.get('/ai/quota').then((r) => r.data),
  uploadImages: (files) => {
    const formData = new FormData();
    for (const f of files) {
      formData.append('images', f);
    }
    return apiClient
      .post('/uploads/images', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data);
  },
  startAnalysis: (payload) => apiClient.post('/ai/listing-analysis', payload).then((r) => r.data),
  getJob: (id) => apiClient.get(`/ai/jobs/${id}`).then((r) => r.data),
  cancelJob: (id) => apiClient.post(`/ai/jobs/${id}/cancel`).then((r) => r.data),
  regenerateField: (jobId, payload) =>
    apiClient.post(`/ai/listing-analysis/${jobId}/regenerate-field`, payload).then((r) => r.data),
  getPriceSuggestion: (params) =>
    apiClient.get('/ai/price-suggestion', { params }).then((r) => r.data),
  getAdminUsage: (days = 30) =>
    apiClient.get('/staff/ai/usage', { params: { days } }).then((r) => r.data),
  listAdminJobs: (params) =>
    apiClient.get('/staff/ai/jobs', { params }).then((r) => r.data),
  updateAdminSettings: (payload) =>
    apiClient.post('/admin/ai/settings', payload).then((r) => r.data),
  toggleKillSwitch: (payload) =>
    apiClient.post('/admin/ai/kill-switch', payload).then((r) => r.data),
};

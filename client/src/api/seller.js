import apiClient from './client';

export const sellerApi = {
  getProfile: () => apiClient.get('/me/seller-profile').then((r) => r.data),
  updateProfile: (payload) => apiClient.put('/me/seller-profile', payload).then((r) => r.data),
  getApplication: () => apiClient.get('/me/seller-application').then((r) => r.data),
  uploadDocument: (file, type) => {
    const fd = new FormData();
    fd.append('type', type);
    fd.append('file', file);
    return apiClient
      .post('/me/seller-application/documents', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data);
  },
  deleteDocument: (id) =>
    apiClient.delete(`/me/seller-application/documents/${id}`).then((r) => r.data),
  submitApplication: () => apiClient.post('/me/seller-application', {}).then((r) => r.data),
  withdrawApplication: () =>
    apiClient.post('/me/seller-application/withdraw', {}).then((r) => r.data),
};

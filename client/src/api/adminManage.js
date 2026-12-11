import apiClient from './client';

export const adminManageApi = {
  listAuctions: (params) => apiClient.get('/admin/auctions', { params }).then((r) => r.data),
  getAuction: (id) => apiClient.get(`/admin/auctions/${id}`).then((r) => r.data),
  moderateAuction: (id, payload) =>
    apiClient.post(`/admin/auctions/${id}/moderate`, payload).then((r) => r.data),
  extendAuction: (id, payload) =>
    apiClient.post(`/admin/auctions/${id}/extend`, payload).then((r) => r.data),
  forceCancelAuction: (id, payload) =>
    apiClient.post(`/admin/auctions/${id}/force-cancel`, payload).then((r) => r.data),
  toggleFeatureAuction: (id) =>
    apiClient.post(`/admin/auctions/${id}/feature`).then((r) => r.data),
  bulkModerateAuctions: (payload) =>
    apiClient.post('/admin/auctions/bulk', payload).then((r) => r.data),

  listUsers: (params) => apiClient.get('/admin/users', { params }).then((r) => r.data),
  getUser: (id, revealEmail = false) =>
    apiClient
      .get(`/admin/users/${id}`, { params: revealEmail ? { revealEmail: true } : {} })
      .then((r) => r.data),
  addUserNote: (id, body) =>
    apiClient.post(`/admin/users/${id}/notes`, { body }).then((r) => r.data),
  deleteUserNote: (id, noteId) =>
    apiClient.delete(`/admin/users/${id}/notes/${noteId}`).then((r) => r.data),
  banUserSecure: (id, payload) =>
    apiClient.post(`/admin/users/${id}/ban-secure`, payload).then((r) => r.data),
  unbanUserSecure: (id, payload) =>
    apiClient.post(`/admin/users/${id}/unban-secure`, payload).then((r) => r.data),
  forcePasswordReset: (id, payload) =>
    apiClient.post(`/admin/users/${id}/force-password-reset`, payload).then((r) => r.data),
};

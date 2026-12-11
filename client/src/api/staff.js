import apiClient from './client';

export const staffApi = {
  listApplications: (params) => apiClient.get('/staff/applications', { params }).then((r) => r.data),
  getApplication: (id) => apiClient.get(`/staff/applications/${id}`).then((r) => r.data),
  claimApplication: (id) =>
    apiClient.post(`/staff/applications/${id}/claim`, {}).then((r) => r.data),
  decideApplication: (id, payload) =>
    apiClient.post(`/staff/applications/${id}/decision`, payload).then((r) => r.data),
  addNote: (id, note) =>
    apiClient.post(`/staff/applications/${id}/notes`, { note }).then((r) => r.data),
  getSignedDocumentUrl: (docId) =>
    apiClient.get(`/staff/documents/${docId}/signed-url`).then((r) => r.data),
  hideAuction: (id, reason) =>
    apiClient.post(`/staff/auctions/${id}/hide`, { reason }).then((r) => r.data),
  unhideAuction: (id) =>
    apiClient.post(`/staff/auctions/${id}/unhide`, {}).then((r) => r.data),
};

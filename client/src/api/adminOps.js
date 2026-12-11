import apiClient from './client';

export const adminOpsApi = {
  getStaffOverview: () => apiClient.get('/admin/staff/overview').then((r) => r.data),
  createInvite: (payload) => apiClient.post('/admin/staff/invites', payload).then((r) => r.data),
  revokeInvite: (id) => apiClient.delete(`/admin/staff/invites/${id}`).then((r) => r.data),
  updatePermissions: (id, payload) =>
    apiClient.patch(`/admin/staff/${id}/permissions`, payload).then((r) => r.data),
  deactivateStaff: (id, payload) =>
    apiClient.post(`/admin/staff/${id}/deactivate`, payload).then((r) => r.data),

  listCategories: () => apiClient.get('/admin/categories').then((r) => r.data),
  createCategory: (payload) => apiClient.post('/admin/categories', payload).then((r) => r.data),
  updateCategory: (id, payload) =>
    apiClient.patch(`/admin/categories/${id}`, payload).then((r) => r.data),
  reorderCategories: (orderedIds) =>
    apiClient.post('/admin/categories/reorder', { orderedIds }).then((r) => r.data),
  deleteCategory: (id) => apiClient.delete(`/admin/categories/${id}`).then((r) => r.data),

  listBanners: () => apiClient.get('/admin/banners').then((r) => r.data),
  createBanner: (payload) => apiClient.post('/admin/banners', payload).then((r) => r.data),
  updateBanner: (id, payload) =>
    apiClient.patch(`/admin/banners/${id}`, payload).then((r) => r.data),
  deleteBanner: (id) => apiClient.delete(`/admin/banners/${id}`).then((r) => r.data),

  listAnnouncements: () => apiClient.get('/admin/announcements').then((r) => r.data),
  createAnnouncement: (payload) =>
    apiClient.post('/admin/announcements', payload).then((r) => r.data),
  cancelAnnouncement: (id) =>
    apiClient.post(`/admin/announcements/${id}/cancel`).then((r) => r.data),
};

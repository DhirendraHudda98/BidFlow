import apiClient from './client';

export const adminApi = {
  listAuctions: (params) => apiClient.get('/admin/auctions', { params }).then((r) => r.data),
  cancelAuction: (id) => apiClient.patch(`/admin/auctions/${id}/cancel`).then((r) => r.data),
  listUsers: (params) => apiClient.get('/admin/users', { params }).then((r) => r.data),
  banUser: (id, reason) => apiClient.post(`/admin/users/${id}/ban`, { reason }).then((r) => r.data),
  unbanUser: (id) => apiClient.post(`/admin/users/${id}/unban`, {}).then((r) => r.data),
  assignRole: (id, role) =>
    apiClient.patch(`/admin/users/${id}/role`, { role }).then((r) => r.data),
  listStaff: () => apiClient.get('/admin/staff').then((r) => r.data),
  inviteStaff: (payload) => apiClient.post('/admin/staff', payload).then((r) => r.data),
  getAuditLog: (params) => apiClient.get('/admin/audit-log', { params }).then((r) => r.data),
  getStats: () => apiClient.get('/admin/stats').then((r) => r.data),
};

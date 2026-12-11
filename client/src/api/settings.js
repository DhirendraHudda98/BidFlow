import apiClient from './client';

export const settingsApi = {
  getSettings: () => apiClient.get('/me/settings').then((r) => r.data),
  patchSection: (section, payload, version) =>
    apiClient
      .patch(`/me/settings/${section}`, payload, {
        headers: version !== undefined ? { 'If-Match': String(version) } : undefined,
      })
      .then((r) => r.data),

  updateProfile: (payload) => apiClient.patch('/me/profile', payload).then((r) => r.data),
  uploadAvatar: (file) => {
    const formData = new FormData();
    formData.append('avatar', file);
    return apiClient
      .post('/me/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data);
  },

  reauth: (payload) => apiClient.post('/me/reauth', payload).then((r) => r.data),
  changePassword: (payload) => apiClient.post('/me/password', payload).then((r) => r.data),

  requestEmailChange: (payload) => apiClient.post('/me/email/change', payload).then((r) => r.data),
  confirmEmailChange: (token) => apiClient.post('/me/email/confirm', { token }).then((r) => r.data),
  cancelEmailChange: (token) => apiClient.post('/me/email/cancel', { token }).then((r) => r.data),

  listSessions: () => apiClient.get('/me/sessions').then((r) => r.data),
  revokeSession: (id) => apiClient.delete(`/me/sessions/${id}`).then((r) => r.data),
  revokeOtherSessions: (payload = {}) =>
    apiClient.post('/me/sessions/revoke-others', payload).then((r) => r.data),

  setup2FA: (payload = {}) => apiClient.post('/me/2fa/setup', payload).then((r) => r.data),
  enable2FA: (totpCode) => apiClient.post('/me/2fa/enable', { totpCode }).then((r) => r.data),
  disable2FA: (payload) => apiClient.post('/me/2fa/disable', payload).then((r) => r.data),

  exportMyData: () => apiClient.post('/me/data-export').then((r) => r.data),
  scheduleAccountDeletion: (payload) =>
    apiClient.post('/me/account/delete', payload).then((r) => r.data),
  cancelAccountDeletion: () => apiClient.post('/me/account/cancel-deletion').then((r) => r.data),

  getPlatformSettings: () => apiClient.get('/admin/platform-settings').then((r) => r.data),
  updatePlatformSettings: (payload) =>
    apiClient.patch('/admin/platform-settings', payload).then((r) => r.data),
};

import apiClient from './client';

export const notificationsApi = {
  list: (params) => apiClient.get('/notifications', { params }).then((r) => r.data),
  markRead: (notificationIds) =>
    apiClient.patch('/notifications/read', { notificationIds }).then((r) => r.data),
};

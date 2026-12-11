import apiClient from './client';

export const auctionsApi = {
  list: (params) => apiClient.get('/auctions', { params }).then((r) => r.data),
  getById: (id) => apiClient.get(`/auctions/${id}`).then((r) => r.data),
  create: (payload) => apiClient.post('/auctions', payload).then((r) => r.data),
  publish: (id) => apiClient.post(`/auctions/${id}/publish`).then((r) => r.data),
  update: (id, payload) => apiClient.patch(`/auctions/${id}`, payload).then((r) => r.data),
  cancel: (id) => apiClient.delete(`/auctions/${id}`).then((r) => r.data),
  getBids: (id, params) => apiClient.get(`/auctions/${id}/bids`, { params }).then((r) => r.data),
  myAuctions: (params) => apiClient.get('/me/auctions', { params }).then((r) => r.data),
  myBids: (params) => apiClient.get('/me/bids', { params }).then((r) => r.data),
  signUpload: () => apiClient.post('/uploads/sign').then((r) => r.data),
};

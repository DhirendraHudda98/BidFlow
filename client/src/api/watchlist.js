import apiClient from './client';

export const watchlistApi = {
  list: (params) => apiClient.get('/watchlist', { params }).then((r) => r.data),
  add: (auctionId) => apiClient.post(`/watchlist/${auctionId}`).then((r) => r.data),
  remove: (auctionId) => apiClient.delete(`/watchlist/${auctionId}`).then((r) => r.data),
};

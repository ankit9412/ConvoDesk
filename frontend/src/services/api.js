import axios from 'axios';

const client = axios.create({
  baseURL: '/api/crm',
  headers: {
    'Content-Type': 'application/json'
  }
});

client.interceptors.request.use((config) => {
  const pass = localStorage.getItem('convodesk_pass');
  if (pass) {
    config.headers['x-admin-pass'] = pass;
  }
  return config;
});

export const crmApi = {
  async get(path, params) {
    const res = await client.get(path, { params });
    return res.data;
  },
  async post(path, body = {}) {
    const res = await client.post(path, body);
    return res.data;
  },
  async patch(path, body = {}) {
    const res = await client.patch(path, body);
    return res.data;
  },
  async put(path, body = {}) {
    const res = await client.put(path, body);
    return res.data;
  },
  async del(path) {
    const res = await client.delete(path);
    return res.data;
  },
  async upload(path, formData) {
    const pass = localStorage.getItem('convodesk_pass');
    const res = await axios.post(`/api/crm${path}`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
        ...(pass ? { 'x-admin-pass': pass } : {})
      }
    });
    return res.data;
  },
  getEventSourceUrl() {
    const pass = localStorage.getItem('convodesk_pass');
    return pass ? `/api/crm/events?pass=${encodeURIComponent(pass)}` : '/api/crm/events';
  }
};

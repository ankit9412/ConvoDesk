import axios from 'axios';

const apiInstance = axios.create({
  headers: {
    'Content-Type': 'application/json'
  }
});

export const api = async (url, opts = {}) => {
  try {
    const config = {
      method: opts.method || 'POST',
      url: '/api' + (url.startsWith('/') ? url : '/' + url),
      data: opts.body || {},
    };
    
    // Pass approval key if exists (kept for compatibility with backend logic if any)
    const key = localStorage.getItem('drx_key');
    if (key && config.data && typeof config.data === 'object') {
        config.data.key = key;
    }

    const response = await apiInstance(config);
    return response.data;
  } catch (error) {
    if (error.response) {
      return error.response.data;
    }
    return { success: false, message: 'Network error' };
  }
};

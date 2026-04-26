const axios = require('axios');

const ML_URL = process.env.ML_SERVICE_URL || 'http://localhost:8002';

// shared http call to the ml service
const mlRequest = async (method, path, data = null, params = null) => {
  try {
    const config = {
      method,
      url: `${ML_URL}${path}`,
      timeout: 180000,
    };
    if (data) config.data = data;
    if (params) config.params = params;

    const response = await axios(config);
    return response.data;
  } catch (error) {
    if (error.code === 'ECONNREFUSED') {
      const err = new Error('ML service is unavailable. Please try again later.');
      err.statusCode = 503;
      throw err;
    }
    if (error.code === 'ECONNABORTED') {
      const err = new Error('ML service request timed out');
      err.statusCode = 504;
      throw err;
    }
    if (error.response) {
      // fastapi sends detail as a string or an array of validation objects
      // turn it into a readable message
      const raw = error.response.data?.detail;
      let message;
      if (typeof raw === 'string') {
        message = raw;
      } else if (Array.isArray(raw)) {
        message = raw
          .map((d) => `${(d.loc || []).slice(-1)[0] || 'field'}: ${d.msg || 'invalid'}`)
          .join('; ');
      } else if (raw && typeof raw === 'object') {
        message = JSON.stringify(raw);
      } else {
        message = 'ML service error';
      }
      const err = new Error(message);
      err.statusCode = error.response.status;
      throw err;
    }
    throw error;
  }
};

// risk score from the questionnaire
const predictRiskProfile = async (profileData) => {
  return mlRequest('POST', '/api/v1/risk/predict', profileData);
};

// main allocation recommendation
const getInvestmentRecommendation = async (profileData) => {
  return mlRequest('POST', '/api/v1/investment/recommend', profileData);
};

// past performance of a given allocation
const getPerformance = async (performanceData) => {
  return mlRequest('POST', '/api/v1/investment/performance', performanceData);
};

// ai vs baselines
const getBenchmarkComparison = async (params) => {
  return mlRequest('GET', '/api/v1/investment/comparison', null, params);
};

// allocation per regime for one risk profile
const getRegimeAllocations = async (params) => {
  return mlRequest('GET', '/api/v1/investment/regime-allocations', null, params);
};

// pick top securities for an asset class
const getSecurities = async (params) => {
  return mlRequest('GET', '/api/v1/investment/securities', null, params);
};

// portfolio risk and stress tests
const getRiskMetrics = async (params) => {
  return mlRequest('GET', '/api/v1/investment/risk-metrics', null, params);
};

// recommendation for a past date (time machine)
const getRecommendationForDate = async (params) => {
  return mlRequest('GET', '/api/v1/investment/recommend-for-date', null, params);
};

module.exports = {
  predictRiskProfile,
  getInvestmentRecommendation,
  getPerformance,
  getBenchmarkComparison,
  getRegimeAllocations,
  getSecurities,
  getRiskMetrics,
  getRecommendationForDate,
};

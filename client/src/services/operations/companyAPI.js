import { apiConnector } from "../apiConnector";
import { company } from "../apis";

export const registerCompanyAPI = async (token, formData) => {
  try {
    const response = await apiConnector(
      "POST",
      company.REGISTER_COMPANY_API,
      formData,
      {
        Authorization: `Bearer ${token}`,
      }
    );

    return response.data;

  } catch (error) {
    console.error("❌ Failed to register company:", error.response?.data || error);
    throw error.response?.data || error;
  }
};

export const getAllCompaniesAPI = async (token, params = {}) => {
  try {
    const qs = new URLSearchParams(params).toString();
    const url = qs ? `${company.GET_ALL_COMPANIES_API}?${qs}` : company.GET_ALL_COMPANIES_API;
    const response = await apiConnector("GET", url, null, {
      Authorization: `Bearer ${token}`,
    });
    return response.data;
  } catch (error) {
    console.error("❌ Failed to fetch companies:", error.response?.data || error);
    throw error.response?.data || error;
  }
};

export const updateCompanyAPI = async (token, companyId, payload) => {
  try {
    const response = await apiConnector(
      "PUT",
      `${company.UPDATE_COMPANY_API}/${companyId}`,
      payload,
      {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      }
    );
    return response.data;
  } catch (error) {
    console.error("❌ Failed to update company:", error.response?.data || error);
    throw error.response?.data || error;
  }
};

export const updateCompanyStatusAPI = async (token, companyId, status) => {
  try {
    const response = await apiConnector(
      "PATCH",
      `${company.UPDATE_COMPANY_STATUS_API}/${companyId}/status`,
      status ? { status } : {},
      {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      }
    );
    return response.data;
  } catch (error) {
    console.error("❌ Failed to update company status:", error.response?.data || error);
    throw error.response?.data || error;
  }
};

export const deleteCompanyAPI = async (token, companyId) => {
  try {
    const response = await apiConnector(
      "DELETE",
      `${company.DELETE_COMPANY_API}/${companyId}`,
      null,
      {
        Authorization: `Bearer ${token}`,
      }
    );
    return response.data;
  } catch (error) {
    console.error("❌ Failed to delete company:", error.response?.data || error);
    throw error.response?.data || error;
  }
};
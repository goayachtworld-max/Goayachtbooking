import { apiConnector } from "../apiConnector";
import { lead } from "../apis";

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const json = (token) => ({ ...auth(token), "Content-Type": "application/json" });

// Companies + yachts the user may use in the lead form
export const getLeadMetaAPI = (token) => apiConnector("GET", lead.META_API, null, auth(token));

export const getLeadsAPI = (params, token) =>
  apiConnector("GET", lead.BASE_API, null, auth(token), params);

export const getLeadAPI = (id, token) => apiConnector("GET", lead.BY_ID_API(id), null, auth(token));

export const createLeadAPI = (data, token) =>
  apiConnector("POST", lead.BASE_API, data, json(token));

export const updateLeadAPI = (id, data, token) =>
  apiConnector("PATCH", lead.BY_ID_API(id), data, json(token));

export const updateLeadStatusAPI = (id, data, token) =>
  apiConnector("PATCH", `${lead.BY_ID_API(id)}/status`, data, json(token));

export const assignLeadAPI = (id, assigneeId, token) =>
  apiConnector("PATCH", `${lead.BY_ID_API(id)}/assign`, { assigneeId }, json(token));

export const addLeadQuotationAPI = (id, data, token) =>
  apiConnector("POST", `${lead.BY_ID_API(id)}/quotations`, data, json(token));

export const addLeadActivityAPI = (id, data, token) =>
  apiConnector("POST", `${lead.BY_ID_API(id)}/activities`, data, json(token));

export const convertLeadAPI = (id, bookingId, token) =>
  apiConnector("POST", `${lead.BY_ID_API(id)}/convert`, { bookingId }, json(token));

export const deleteLeadAPI = (id, token) =>
  apiConnector("DELETE", lead.BY_ID_API(id), null, auth(token));

export const checkLeadDuplicateAPI = (phone, excludeId, token, companyId) =>
  apiConnector("GET", lead.CHECK_DUPLICATE_API, null, auth(token), {
    phone,
    ...(excludeId ? { excludeId } : {}),
    ...(companyId ? { companyId } : {}),
  });

export const getLeadSummaryAPI = (params, token) =>
  apiConnector("GET", lead.SUMMARY_API, null, auth(token), params);

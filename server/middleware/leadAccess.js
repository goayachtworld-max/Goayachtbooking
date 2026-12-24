// Leads are for admin, backdesk and onsite (Staff). Anything else gets 403.
// Who sees which lead is decided in lead.controller.js (ownScope).
// This runs after authMiddleware, so req.user is already set.
import { EmployeeModel } from "../models/employee.model.js";

export const leadAccess = async (req, res, next) => {
  const type = req.user?.type;
  if (type !== "admin" && type !== "backdesk" && type !== "onsite") {
    return res.status(403).json({
      success: false,
      message: "Leads are not available for your role",
    });
  }
  try {
    const companyFilter = { company: { $in: req.user.company || [] } };
    if (type === "admin") {
      // Admin sees Admin + Staff leads, never Agent (backdesk) leads
      req.leadBackdeskIds = await EmployeeModel.find({ ...companyFilter, type: "backdesk" }).distinct("_id");
    } else if (type === "onsite") {
      // Staff (onsite) also see the leads that belong to the admins of their company, never Agent (backdesk) leads
      const [admins, backdesk] = await Promise.all([
        EmployeeModel.find({ ...companyFilter, type: "admin" }).distinct("_id"),
        EmployeeModel.find({ ...companyFilter, type: "backdesk" }).distinct("_id"),
      ]);
      req.leadAdminIds = admins;
      req.leadBackdeskIds = backdesk;
    }
    next();
  } catch (err) {
    next(err);
  }
};

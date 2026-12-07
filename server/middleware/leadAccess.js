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
    // Staff (onsite) also see the leads that belong to the admins of their company
    if (type === "onsite") {
      req.leadAdminIds = await EmployeeModel.find({ type: "admin", company: { $in: req.user.company || [] } }).distinct("_id");
    }
    next();
  } catch (err) {
    next(err);
  }
};

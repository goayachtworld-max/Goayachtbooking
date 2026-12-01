// Leads are for admin, backdesk and onsite (Staff). Anything else gets 403.
// Each person still only ever sees the leads THEY created (see lead.controller.js).
// This runs after authMiddleware, so req.user is already set.
export const leadAccess = (req, res, next) => {
  const type = req.user?.type;
  if (type !== "admin" && type !== "backdesk" && type !== "onsite") {
    return res.status(403).json({
      success: false,
      message: "Leads are not available for your role",
    });
  }
  next();
};

// Leads are for admin and backdesk only. Onsite (and anything else) gets 403.
// This runs after authMiddleware, so req.user is already set.
export const leadAccess = (req, res, next) => {
  const type = req.user?.type;
  if (type !== "admin" && type !== "backdesk") {
    return res.status(403).json({
      success: false,
      message: "Leads are not available for your role",
    });
  }
  next();
};

// Staff (onsite) can VIEW every booking of their company but never change one.
// Put this in front of every route that edits a booking or its payments.
export const noStaffWrite = (req, res, next) => {
  if (req.user?.type === "onsite") {
    return res.status(403).json({ success: false, error: "Staff have view-only access to bookings", message: "Staff have view-only access to bookings" });
  }
  next();
};

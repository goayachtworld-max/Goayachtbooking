import express from "express";
import {
  createBooking,
  getBookings,
  getBookingHistory,
  getBookingById,
  updateBooking,
  updateBookingYachtInfo,
  updateBookingExtraDetails,
  getPublicBookingByTicket,
  updateBookingAmounts,
  getPastBookings,
  getBookingStats,
  settleBooking,
} from "../controllers/booking.controller.js";
import { bookingSchema } from "../validators/booking.validator.js";
import { validate } from "../middleware/validate.js";
import { authMiddleware, onlyAdmin } from "../middleware/auth.js";
import { noStaffWrite } from "../middleware/noStaffWrite.js";
import { getEmployeesForBooking } from "../controllers/employee.controller.js";

const router = express.Router();

router.post("/", authMiddleware, validate(bookingSchema), createBooking);
router.get("/", authMiddleware, getBookings);
router.get("/public/:id", getPublicBookingByTicket);        // ⚠️ must be before /:id
router.get("/stats", authMiddleware, getBookingStats);   // dashboard counts (no booking details)
router.get("/past", authMiddleware, getPastBookings);           // Reports page — past bookings
router.get("/:id/history", authMiddleware, getBookingHistory);   // who did what on this booking
router.get("/:id", authMiddleware, getBookingById);

router.put("/:id", authMiddleware, noStaffWrite, updateBooking);                                      // Update status + payment
router.put("/reschedule/:bookingId", authMiddleware, noStaffWrite, updateBookingYachtInfo);           // Update time and yacht
router.patch("/extra-details/:bookingId", authMiddleware, noStaffWrite, updateBookingExtraDetails);   // Update extra details
router.patch("/:bookingId/amounts", authMiddleware, updateBookingAmounts);              // Admin: update quoted/token amounts
router.patch("/:bookingId/settle", authMiddleware, noStaffWrite, settleBooking);                       // Reports: settle / un-settle

export default router;
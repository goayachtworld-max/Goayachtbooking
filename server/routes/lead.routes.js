import express from "express";
import { authMiddleware } from "../middleware/auth.js";
import { leadAccess } from "../middleware/leadAccess.js";
import { validate } from "../middleware/validate.js";
import {
  createLeadSchema,
  updateLeadSchema,
  statusSchema,
  quotationSchema,
  activitySchema,
  convertSchema,
  assignSchema,
} from "../validators/lead.validator.js";
import {
  createLead,
  listLeads,
  getLead,
  updateLead,
  updateLeadStatus,
  addQuotation,
  addActivity,
  convertLead,
  deleteLead,
  checkDuplicate,
  getSummary,
  getMeta,
  assignLead,
} from "../controllers/lead.controller.js";

const router = express.Router();

// Every lead route: logged in AND admin/backdesk/onsite (Staff).
router.use(authMiddleware, leadAccess);

// Fixed paths first, so they are never mistaken for an :id
router.get("/summary", getSummary);
router.get("/meta", getMeta);
router.get("/check-duplicate", checkDuplicate);

router.post("/", validate(createLeadSchema), createLead);
router.get("/", listLeads);

router.get("/:id", getLead);
router.patch("/:id", validate(updateLeadSchema), updateLead);
router.patch("/:id/status", validate(statusSchema), updateLeadStatus);
router.patch("/:id/assign", validate(assignSchema), assignLead);
router.post("/:id/quotations", validate(quotationSchema), addQuotation);
router.post("/:id/activities", validate(activitySchema), addActivity);
router.post("/:id/convert", validate(convertSchema), convertLead);
router.delete("/:id", deleteLead);

export default router;

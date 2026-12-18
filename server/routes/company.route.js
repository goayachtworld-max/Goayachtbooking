import express from "express";
import {
  createCompany,
  registerAdminWithCompany,
  getAllCompanies,
  getCompanyById,
  updateCompany,
  updateCompanyStatus,
  deleteCompany,
} from "../controllers/company.controller.js";
import { authMiddleware } from "../middleware/auth.js";

const onlySystemAdmin = (req, res, next) => {
  if (!req.user?.systemAdministrator) {
    return res.status(403).json({
      success: false,
      message: "Only System Administrator can perform this action",
    });
  }
  next();
};

const companyRouter = express.Router();

companyRouter.post("/CreateCompany", authMiddleware, onlySystemAdmin, createCompany);
companyRouter.get("/",               authMiddleware, onlySystemAdmin, getAllCompanies);
companyRouter.get("/:id",            authMiddleware, onlySystemAdmin, getCompanyById);
companyRouter.post("/",              authMiddleware, onlySystemAdmin, registerAdminWithCompany);
companyRouter.put("/:id",            authMiddleware, onlySystemAdmin, updateCompany);
companyRouter.patch("/:id/status",   authMiddleware, onlySystemAdmin, updateCompanyStatus);
companyRouter.delete("/:id",         authMiddleware, onlySystemAdmin, deleteCompany);

export default companyRouter;
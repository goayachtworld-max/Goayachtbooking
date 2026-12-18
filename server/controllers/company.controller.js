import { CompanyModel } from "../models/company.model.js";
import { EmployeeModel } from "../models/employee.model.js";
import { YachtModel } from "../models/yacht.model.js";
import mongoose from "mongoose";
import bcrypt from "bcrypt";

export const createCompany = async (req, res, next) => {
  try {
    const { name, code, email, contact, address, adminId } = req.body;

    // 1️⃣ Validate input
    if (!name || !code || !adminId) {
      return res.status(400).json({
        success: false,
        message: "name, code and adminId are required"
      });
    }
    // 2️⃣ Verify admin exists & role
    // const admin = await EmployeeModel.findById(adminId).select("_id type status");
    // if (!admin) {
    //   return res.status(404).json({
    //     success: false,
    //     message: "Admin not found"
    //   });
    // }

    // if (admin.type !== "admin") {
    //   return res.status(403).json({
    //     success: false,
    //     message: "Provided user is not an admin"
    //   });
    // }

    // if (admin.status !== "active") {
    //   return res.status(403).json({
    //     success: false,
    //     message: "Admin is inactive"
    //   });
    // }

    // 3️⃣ Check duplicate company
    const existingCompany = await CompanyModel.findOne({
      $or: [{ name }, { code }]
    });

    if (existingCompany) {
      return res.status(409).json({
        success: false,
        message: "Company with same name or code already exists"
      });
    }

    // 4️⃣ Create company
    const company = await CompanyModel.create({
      name,
      code,
      email,
      contact,
      address,
      companyOwner: adminId
    });

    // 5️⃣ Attach company to admin
    await EmployeeModel.findByIdAndUpdate(
      adminId,
      { $addToSet: { company: company._id } }
    );

    return res.status(201).json({
      success: true,
      message: "Company created successfully",
      company
    });

  } catch (error) {
    next(error);
  }
};


export const registerAdminWithCompany = async (req, res, next) => {
  const session = await mongoose.startSession();

  try {
    // 🔐 0️⃣ Check System Administrator Access
    if (!req.user?.systemAdministrator) {
      return res.status(403).json({
        success: false,
        message: "Only System Administrator can create company"
      });
    }

    session.startTransaction();

    const {
      username,
      password,
      name,
      email,
      contact,
      companyName,
      companyCode,
      address
    } = req.body;

    // 1️⃣ Validate required fields
    if (!username || !password || !companyName || !companyCode) {
      await session.abortTransaction();
      return res.status(400).json({
        success: false,
        message: "Missing required fields"
      });
    }

    // 2️⃣ Normalize username
    const normalizedUsername = username.toLowerCase();

    // 3️⃣ Check duplicate username
    const existingUser = await EmployeeModel
      .findOne({ username: normalizedUsername })
      .session(session);

    if (existingUser) {
      await session.abortTransaction();
      return res.status(409).json({
        success: false,
        message: "Username already exists"
      });
    }

    // 4️⃣ Check duplicate company
    const existingCompany = await CompanyModel.findOne({
      $or: [
        { name: companyName },
        { code: companyCode }
      ]
    }).session(session);

    if (existingCompany) {
      await session.abortTransaction();
      return res.status(409).json({
        success: false,
        message: "Company with same name or code already exists"
      });
    }

    // 5️⃣ Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 6️⃣ Create Admin (NOT system admin)
    const admin = await EmployeeModel.create([{
      type: "admin",
      username: normalizedUsername,
      password: hashedPassword,
      name,
      email,
      contact,
      systemAdministrator: false // 🔐 force false
    }], { session });

    // 7️⃣ Create Company
    const company = await CompanyModel.create([{
      name: companyName,
      code: companyCode,
      email,
      contact,
      address,
      companyOwner: admin[0]._id
    }], { session });

    // 8️⃣ Bind company to admin
    admin[0].company = [company[0]._id];
    await admin[0].save({ session });

    await session.commitTransaction();
    session.endSession();

    admin[0].password = null;

    return res.status(201).json({
      success: true,
      message: "Admin & Company created successfully",
      admin: admin[0],
      company: company[0]
    });

  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    next(error);
  }
};

const attachCounts = async (companies) => {
  if (!companies.length) return [];
  const ids = companies.map((c) => c._id);

  const [empAgg, yachtAgg] = await Promise.all([
    EmployeeModel.aggregate([
      { $match: { company: { $in: ids } } },
      { $unwind: "$company" },
      { $match: { company: { $in: ids } } },
      { $group: { _id: "$company", count: { $sum: 1 } } },
    ]),
    YachtModel.aggregate([
      { $match: { company: { $in: ids } } },
      { $group: { _id: "$company", count: { $sum: 1 } } },
    ]),
  ]);

  const empMap = new Map(empAgg.map((e) => [String(e._id), e.count]));
  const yachtMap = new Map(yachtAgg.map((y) => [String(y._id), y.count]));

  return companies.map((c) => ({
    ...c,
    employeeCount: empMap.get(String(c._id)) || 0,
    yachtCount: yachtMap.get(String(c._id)) || 0,
  }));
};

export const getAllCompanies = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status && ["active", "inactive"].includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const companies = await CompanyModel.find(filter)
      .sort({ createdAt: -1 })
      .populate("companyOwner", "name username email contact status type")
      .lean();

    const withCounts = await attachCounts(companies);

    res.json({ success: true, companies: withCounts });
  } catch (error) {
    next(error);
  }
};

export const getCompanyById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid company ID" });
    }

    const company = await CompanyModel.findById(req.params.id)
      .populate("companyOwner", "name username email contact status type")
      .lean();

    if (!company) {
      return res.status(404).json({ success: false, message: "Company not found" });
    }

    const [withCounts] = await attachCounts([company]);
    res.json({ success: true, company: withCounts });
  } catch (error) {
    next(error);
  }
};

export const updateCompany = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid company ID" });
    }

    const { name, code, email, contact, address, disclaimer, status } = req.body;
    const trimmedName = typeof name === "string" ? name.trim() : "";
    const trimmedCode = typeof code === "string" ? code.trim().toUpperCase() : "";

    if (!trimmedName || trimmedName.length < 2 || !trimmedCode) {
      return res.status(400).json({
        success: false,
        message: "Valid company name (min 2 chars) and code are required",
      });
    }

    const duplicate = await CompanyModel.findOne({
      _id: { $ne: req.params.id },
      $or: [{ name: trimmedName }, { code: trimmedCode }],
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "Another company with the same name or code already exists",
      });
    }

    const updateFields = {
      name: trimmedName,
      code: trimmedCode,
      email: typeof email === "string" && email.trim() ? email.trim().toLowerCase() : undefined,
      contact: typeof contact === "string" && contact.trim() ? contact.trim() : undefined,
      address: typeof address === "string" ? address.trim() : undefined,
      disclaimer: typeof disclaimer === "string" ? disclaimer.trim() : undefined,
    };

    if (status && ["active", "inactive"].includes(status)) {
      updateFields.status = status;
    }

    const unsetFields = {};
    if (email !== undefined && !String(email).trim()) unsetFields.email = "";
    if (contact !== undefined && !String(contact).trim()) unsetFields.contact = "";

    const updateOp = Object.keys(unsetFields).length
      ? { $set: updateFields, $unset: unsetFields }
      : { $set: updateFields };

    const updated = await CompanyModel.findByIdAndUpdate(
      req.params.id,
      updateOp,
      { new: true, runValidators: true }
    )
      .populate("companyOwner", "name username email contact status type")
      .lean();

    if (!updated) {
      return res.status(404).json({ success: false, message: "Company not found" });
    }

    const [withCounts] = await attachCounts([updated]);
    res.json({ success: true, message: "Company updated successfully", company: withCounts });
  } catch (error) {
    next(error);
  }
};

export const updateCompanyStatus = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid company ID" });
    }

    const existing = await CompanyModel.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Company not found" });
    }

    const nextStatus =
      req.body?.status && ["active", "inactive"].includes(req.body.status)
        ? req.body.status
        : existing.status === "active"
        ? "inactive"
        : "active";

    existing.status = nextStatus;
    await existing.save();

    const populated = await CompanyModel.findById(existing._id)
      .populate("companyOwner", "name username email contact status type")
      .lean();
    const [withCounts] = await attachCounts([populated]);

    res.json({
      success: true,
      message: `Company ${nextStatus === "active" ? "activated" : "deactivated"} successfully`,
      company: withCounts,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteCompany = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid company ID" });
    }

    if ((req.user.company || []).includes(String(req.params.id))) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete your own assigned company",
      });
    }

    const deleted = await CompanyModel.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Company not found" });
    }

    await EmployeeModel.updateMany(
      { company: deleted._id },
      { $pull: { company: deleted._id } }
    );

    res.json({ success: true, message: "Company deleted successfully" });
  } catch (error) {
    next(error);
  }
};
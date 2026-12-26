import { z } from 'zod';

export const bookingSchema = z.object({
  customerId: z.string().min(1, "Customer ID is required"),
  employeeId: z.string().optional(),
  createdBy: z.string().optional(),
  onBehalfEmployeeId: z.string().optional(),
  transactionIds: z.array(z.string()).optional(),
  yachtId: z.string().min(1, "Yaut Id required"),
  date: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: "Date must be a valid ISO date string"
  }),
  duration: z.string().min(1, "Time is required").optional(),
  startTime: z.string().min(1, "Start Time is required"),
  endTime: z.string().min(1, "End Time is required"),
  quotedAmount: z.number().min(0, "Quoted amount must be >= 0"),
  tokenAmount: z.number().min(0, "Token amount must be >= 0").optional().nullable(),
  sailingHours: z.number().min(0, "Sailing hours must be >= 0").optional().nullable(),
  anchoringHours: z.number().min(0, "Anchoring hours must be >= 0").optional().nullable(),
  calculatedAmount: z.number().min(0, "Calculated amount must be >= 0").optional().nullable(),
  status: z.enum(['pending', 'confirmed', 'cancelled']).optional(),
  bookingStatus: z.enum(['pending', 'confirmed', 'cancelled']).optional(),
  numPeople: z.number().min(1, "Number of people must be >= 0"),
  extraDetails: z.string().optional(),
  companyNote: z.string().max(1000, "Company note must be under 1000 characters").optional(),
  // "Create" (no WhatsApp) vs "Create & send WhatsApp" on the Create Booking page
  skipWhatsApp: z.boolean().optional(),
});
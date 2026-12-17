import { z } from 'zod';

export const demandSchema = z.object({
    customerName: z.string().trim().nullish(),
    customerId:   z.string().nullish(),
    agentName:    z.string().trim().nullish(),
    agentId:      z.string().nullish(),
    yachtName:    z.string().trim().nullish(),
    yachtId:      z.string().nullish(),
    date: z.string().refine((val) => !isNaN(Date.parse(val)), {
        message: 'Date must be a valid ISO date string'
    }),
    time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, {
        message: 'Time must be in HH:MM (24-hour) format'
    }),
    notes:  z.string().trim().nullish(),
    status: z.enum(['pending', 'confirmed', 'completed', 'cancelled']).optional(),
}).refine(
    (data) => !!(data.customerName?.trim() || data.agentName?.trim()),
    { message: 'At least one of customerName or agentName is required' }
);
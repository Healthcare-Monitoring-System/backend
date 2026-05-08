/**
 * Zod validation schemas for vital signs and patient data.
 * Centralized validation to ensure consistent input handling across routes.
 */

import { z, ZodError } from 'zod';

// Task 4.4.1: Validate patientId as numeric string
export const PatientIdSchema = z.string().regex(/^\d+$/, 'Patient ID must be a numeric string');

// Task 4.4.2: Heart rate validation (30-250 bpm)
export const HeartRateSchema = z.number()
  .min(30, 'Heart rate too low (min 30)')
  .max(250, 'Heart rate too high (max 250)');

// Task 4.4.3: Temperature validation (30.0-45.0°C)
export const TemperatureSchema = z.number()
  .min(30.0, 'Temperature too low (min 30.0°C)')
  .max(45.0, 'Temperature too high (max 45.0°C)');

// Task 4.4.4: Oxygen level validation (0-100%)
export const BloodOxygenSchema = z.number()
  .min(0, 'Oxygen level too low (min 0%)')
  .max(100, 'Oxygen level too high (max 100%)');

// Task 4.4.5: Timestamp validation (ISO 8601 string)
export const TimestampSchema = z.string().datetime('Timestamp must be a valid ISO 8601 datetime string');

/**
 * Task 4.4.2-4.4.5: Comprehensive vital signs validation schema
 * Supports both "pulse"/"spo2"/"temperature" and alternative field names
 */
export const IncomingVitalSignsSchema = z.object({
  // Heart rate - accepts "pulse" or "hr"
  pulse: HeartRateSchema.optional(),
  hr: HeartRateSchema.optional(),

  // Oxygen level - accepts "bloodOxygen", "spo2", or "oxygen"
  bloodOxygen: BloodOxygenSchema.optional(),
  spo2: BloodOxygenSchema.optional(),
  oxygen: BloodOxygenSchema.optional(),

  // Temperature
  temperature: TemperatureSchema.optional(),

  // Timestamp - accepts "timestamp", "ts", or "time"
  timestamp: TimestampSchema.optional(),
  ts: TimestampSchema.optional(),
  time: TimestampSchema.optional(),

  // Optional: device metadata
  deviceId: z.string().optional(),
  patientId: z.string().optional(),
  isFalling: z.boolean().optional(),
  isMoving: z.boolean().optional(),
}).strict().refine(
  (data) => {
    // At least one vital sign must be present
    return (
      data.pulse !== undefined ||
      data.hr !== undefined ||
      data.bloodOxygen !== undefined ||
      data.spo2 !== undefined ||
      data.oxygen !== undefined ||
      data.temperature !== undefined
    );
  },
  { message: 'At least one vital sign (pulse, temperature, or oxygen) must be provided' }
).refine(
  (data) => {
    // At least one timestamp field must be present
    return data.timestamp !== undefined || data.ts !== undefined || data.time !== undefined;
  },
  { message: 'A timestamp field (timestamp, ts, or time) must be provided' }
);

/**
 * Formatted validation error response
 * Task 4.4.6: Error handling for validation failures
 */
export interface ValidationErrorResponse {
  success: false;
  errors: Array<{
    field: string;
    message: string;
  }>;
}

/**
 * Parse Zod errors into a standardized format
 * Task 4.4.6: Format errors clearly for API responses
 */
export function formatZodErrors(error: ZodError): ValidationErrorResponse {
  return {
    success: false,
    errors: error.issues.map((issue) => ({
      field: issue.path.join('.') || 'unknown',
      message: issue.message,
    })),
  };
}

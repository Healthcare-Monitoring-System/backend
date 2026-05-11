/**
 * Admin Dashboard metrics endpoint.
 * Returns aggregated metrics for dashboard display.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

export interface AdminDashboardMetrics {
  totalUsers: number;
  totalDoctors: number;
  totalPatients: number;
  totalDevices: number;
  activeAlerts: number;
  alertTrends: Array<{
    day: string;
    date: string;
    count: number;
  }>;
  recentPatients: Array<{
    id: string;
    name: string;
    email?: string;
    status?: string;
  }>;
}

/**
 * GET /api/v1/admin/dashboard/metrics
 * Returns aggregated metrics for the admin dashboard.
 */
router.get('/metrics', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    // Generate array of last 7 days
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sevenDaysAgo);
      d.setDate(d.getDate() + i);
      return {
        dayName: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dateStr: d.toISOString().split('T')[0],
        dateObj: d,
      };
    });

    // Count users by role
    const [
      usersResult,
      doctorsCount,
      patientsCount,
      devicesCount,
      activeAlertsCount,
      recentPatientsData,
      alertsByDay,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.doctor.count(),
      prisma.patient.count(),
      prisma.device.count(),
      prisma.alert.count({
        where: {
          acknowledged: false,
        },
      }),
      prisma.patient.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
      }),
      // Get all alerts from the last 7 days, then group by date
      prisma.alert.findMany({
        where: {
          ts: {
            gte: sevenDaysAgo,
          },
        },
        select: {
          ts: true,
        },
      }),
    ]);

    // Group alerts by date
    const alertCounts: Record<string, number> = {};
    for (const day of days) {
      alertCounts[day.dateStr] = 0;
    }

    for (const alert of alertsByDay) {
      const alertDateStr = alert.ts.toISOString().split('T')[0];
      if (alertDateStr in alertCounts) {
        alertCounts[alertDateStr]++;
      }
    }

    // Build alert trends with day names
    const alertTrends = days.map((day) => ({
      day: day.dayName,
      date: day.dateStr,
      count: alertCounts[day.dateStr] || 0,
    }));

    // Format recent patients
    const recentPatients = recentPatientsData.map((p) => ({
      id: p.id.toString(),
      name: p.user
        ? `${p.user.firstName} ${p.user.lastName}`
        : 'Unknown Patient',
      email: p.user?.email,
      status: p.overallStatus || 'normal',
    }));

    const response: AdminDashboardMetrics = {
      totalUsers: usersResult,
      totalDoctors: doctorsCount,
      totalPatients: patientsCount,
      totalDevices: devicesCount,
      activeAlerts: activeAlertsCount,
      alertTrends,
      recentPatients,
    };

    res.json(response);
  } catch (err) {
    console.error('Error fetching admin dashboard metrics:', err);
    const e = err as AppError;
    if (!e.statusCode) {
      e.statusCode = 500;
      e.message = 'Error fetching dashboard metrics';
    }
    next(e);
  }
});

export default router;

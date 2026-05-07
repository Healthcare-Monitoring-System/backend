/**
 * Prometheus Metrics Middleware - Light Version
 * Simplified tracking for limited storage
 */

import { Request, Response, NextFunction } from 'express';
import {
  httpRequestsTotal,
  httpRequestDurationSeconds,
  backendErrorsTotal,
} from '../lib/prometheus-light';

export const metricsMiddlewareLight = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const startTime = Date.now();

  const originalSend = res.send.bind(res);

  res.send = (data: any) => {
    const duration = (Date.now() - startTime) / 1000;
    const status = res.statusCode;

    // Track request count and duration
    httpRequestsTotal.labels(String(status)).inc();
    httpRequestDurationSeconds.labels(String(status)).observe(duration);

    // Track errors
    if (status >= 400) {
      backendErrorsTotal.inc();
    }

    return originalSend(data);
  };

  next();
};

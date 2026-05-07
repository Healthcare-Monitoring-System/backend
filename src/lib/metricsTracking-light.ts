/**
 * Metrics Tracking Helpers - Light Version
 * Simple functions for business metric tracking
 */

import {
  vitalsReceivedTotal,
  vitalsInvalidTotal,
  alertsGeneratedTotal,
  activeSessions,
  healthCheckStatus,
} from '../lib/prometheus-light';

export const trackVitalReceived = () => {
  vitalsReceivedTotal.inc();
};

export const trackVitalInvalid = () => {
  vitalsInvalidTotal.inc();
};

export const trackAlertGenerated = () => {
  alertsGeneratedTotal.inc();
};

export const setActiveSessions = (count: number) => {
  activeSessions.set(count);
};

export const setHealthStatus = (healthy: boolean) => {
  healthCheckStatus.set(healthy ? 1 : 0);
};

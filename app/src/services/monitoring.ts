import * as Sentry from '@sentry/react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { ComponentType } from 'react';

import { scrubUrl, scrubValue } from './scrub';

/**
 * Crash and error reporting (Sentry). Turned off unless EXPO_PUBLIC_SENTRY_DSN is set,
 * so local dev and tests send nothing by default.
 *
 * Privacy (CLAUDE.md): no default PII, no screenshots, no session replay, no view
 * hierarchy; every event and breadcrumb is scrubbed of coordinates, phone numbers,
 * emails and tracking tokens before it leaves the phone.
 */
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

export const monitoringEnabled = Boolean(DSN);

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export function initMonitoring(): void {
  if (!DSN) return;
  Sentry.init({
    dsn: DSN,
    environment: __DEV__ ? 'development' : 'production',
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    maxBreadcrumbs: 50,
    // Screen-load timing only (route names, never params). Native frame timings
    // don't exist in Expo Go.
    tracesSampleRate: __DEV__ ? 1.0 : 0.2,
    enableNativeFramesTracking: !inExpoGo,
    integrations: [Sentry.expoRouterIntegration({ enableTimeToInitialDisplay: !inExpoGo })],
    beforeBreadcrumb(breadcrumb) {
      // Console output can contain anything; we don't log on purpose, so drop it.
      if (breadcrumb.category === 'console') return null;
      return scrubValue(breadcrumb);
    },
    beforeSend(event) {
      const scrubbed = scrubValue(event);
      if (scrubbed.request?.url) scrubbed.request.url = scrubUrl(scrubbed.request.url);
      if (scrubbed.request) {
        delete scrubbed.request.data;
        delete scrubbed.request.query_string;
        delete scrubbed.request.cookies;
        delete scrubbed.request.headers;
      }
      delete scrubbed.user;
      return scrubbed;
    },
    beforeSendTransaction(event) {
      const scrubbed = scrubValue(event);
      const route = scrubbed.contexts?.trace?.data as { route?: { params?: unknown } } | undefined;
      if (route?.route) delete route.route.params;
      delete scrubbed.user;
      return scrubbed;
    },
  });
}

/** Reports an unexpected error. Expected ones (bad code, offline, rule checks) aren't sent. */
export function reportError(error: unknown, context?: string): void {
  if (!DSN) return;
  Sentry.captureException(error, context ? { tags: { where: context } } : undefined);
}

/** Wraps the root component so render crashes are reported. No-op without a DSN. */
export function withMonitoring<P extends Record<string, unknown>>(Root: ComponentType<P>): ComponentType<P> {
  return DSN ? Sentry.wrap(Root) : Root;
}

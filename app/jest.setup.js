// The Sentry SDK ships ESM that Jest can't load; tests never report anything anyway.
jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  captureException: jest.fn(),
  wrap: (component) => component,
  expoRouterIntegration: jest.fn(),
}));

// Isolate guest creation bursts without changing the application's quotas.
// The studio journeys also start fresh sessions across all three viewports.
export const ports = {
  desktop: 3131,
  tablet: 3132,
  mobile: 3133,
  studio: 3134,
  profile: 3135,
};
export const origin = (port: number) => `http://127.0.0.1:${port}`;

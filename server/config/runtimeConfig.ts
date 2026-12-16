export interface AssetsFetcherBinding {
  fetch(request: Request | string, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectStubBinding {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceBinding {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubBinding;
}

export interface WorkerEnvBindings {
  ASSETS?: AssetsFetcherBinding;
  ADMIN_AUTH_DO?: DurableObjectNamespaceBinding;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
  APP_URL?: string;
  CORS_ALLOWED_ORIGINS?: string;
}

export interface ServerRuntimeConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseSecretKey: string;
  adminPassword: string;
  adminSessionSecret: string;
  appUrl: string;
  corsAllowedOrigins: string[];
}

function readProcessEnv(name: string): string {
  if (typeof process === 'undefined' || !process.env) {
    return '';
  }
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

function readBindingOrEnv(
  bindings: WorkerEnvBindings | undefined,
  key: keyof Pick<
    WorkerEnvBindings,
    | 'SUPABASE_URL'
    | 'SUPABASE_PUBLISHABLE_KEY'
    | 'SUPABASE_SECRET_KEY'
    | 'ADMIN_PASSWORD'
    | 'ADMIN_SESSION_SECRET'
    | 'APP_URL'
    | 'CORS_ALLOWED_ORIGINS'
  >
): string {
  const fromBinding = bindings?.[key];
  if (typeof fromBinding === 'string' && fromBinding.trim()) {
    return fromBinding.trim();
  }
  return readProcessEnv(key);
}

function readRawBindingOrEnv(
  bindings: WorkerEnvBindings | undefined,
  key: 'ADMIN_PASSWORD'
): string {
  const fromBinding = bindings?.[key];
  if (typeof fromBinding === 'string') {
    return fromBinding;
  }
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return process.env[key] ?? '';
  }
  return '';
}

export function resolveRuntimeConfig(
  bindings?: WorkerEnvBindings
): ServerRuntimeConfig {
  const rawAllowed = readBindingOrEnv(bindings, 'CORS_ALLOWED_ORIGINS');
  const corsAllowedOrigins = rawAllowed
    ? rawAllowed
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [];

  return {
    supabaseUrl: readBindingOrEnv(bindings, 'SUPABASE_URL'),
    supabasePublishableKey: readBindingOrEnv(bindings, 'SUPABASE_PUBLISHABLE_KEY'),
    supabaseSecretKey: readBindingOrEnv(bindings, 'SUPABASE_SECRET_KEY'),
    adminPassword: readRawBindingOrEnv(bindings, 'ADMIN_PASSWORD'),
    adminSessionSecret: readBindingOrEnv(bindings, 'ADMIN_SESSION_SECRET'),
    appUrl: readBindingOrEnv(bindings, 'APP_URL'),
    corsAllowedOrigins,
  };
}

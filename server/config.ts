import dotenv from 'dotenv';
import crypto from 'node:crypto';
import { resolveGeminiModel } from '../src/shared/modelConfig';

dotenv.config();

const resolvedModel = resolveGeminiModel(process.env.GEMINI_MODEL);

export const serverConfig = {
  port: Number(process.env.PORT || 3000),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: resolvedModel.model,
  geminiModelFallbackApplied: resolvedModel.usedDefaultFallback,
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  googleCloudProject: process.env.GOOGLE_CLOUD_PROJECT || '',
  googleApplicationCredentials: process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
  vapiApiKey: process.env.VAPI_API_KEY || '',
  vapiAssistantId: process.env.VAPI_ASSISTANT_ID || '',
  vapiPhoneNumberId: process.env.VAPI_PHONE_NUMBER_ID || '',
  vapiWebhookSecret: process.env.VAPI_WEBHOOK_SECRET || '',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  staffPasscode: process.env.STAFF_PASSCODE || '',
  sessionSecret:
    process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
};

export function getIntegrationHealth() {
  return {
    geminiConfigured: Boolean(serverConfig.geminiApiKey),
    geminiModel: serverConfig.geminiModel,
    geminiModelFallbackApplied: serverConfig.geminiModelFallbackApplied,
    supabaseConfigured: Boolean(
      serverConfig.supabaseUrl && serverConfig.supabaseServiceRoleKey
    ),
    googleCloudSpeechConfigured: Boolean(
      serverConfig.googleCloudProject && serverConfig.googleApplicationCredentials
    ),
    vapiConfigured: Boolean(serverConfig.vapiApiKey),
    vapiApiKeyConfigured: Boolean(serverConfig.vapiApiKey),
    vapiAssistantConfigured: Boolean(serverConfig.vapiAssistantId),
    vapiPhoneNumberConfigured: Boolean(serverConfig.vapiPhoneNumberId),
    vapiWebhookProtected: Boolean(serverConfig.vapiWebhookSecret),
    vapiAssistantId: serverConfig.vapiAssistantId || null,
    vapiPhoneNumberId: serverConfig.vapiPhoneNumberId || null,
    runtimeMode: 'Node.js Express Preview Adapter (FastAPI source in /backend)',
  };
}
